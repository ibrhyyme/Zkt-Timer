// Built on its own into dist/solve-reel.js and loaded only when a reel is made, so the
// video library stays out of the main bundle. Exposes window.__zktSolveReel.
import {
	Input,
	Output,
	BlobSource,
	BufferTarget,
	Mp4OutputFormat,
	MP4,
	QTFF,
	ALL_FORMATS,
	CanvasSink,
	CanvasSource,
	AudioSample,
	AudioSampleSink,
	AudioSampleSource,
	EncodedAudioPacketSource,
	EncodedPacketSink,
	InputAudioTrack,
	canEncodeAudio,
} from 'mediabunny';
import type {ComposeParams, SolveReelComposer} from './compose-types';
import {addClicks} from './turn_sound';

const FPS = 30;
const KEY_FRAME_SEC = 2;
const AUDIO_BITRATE = 128e3;
/** Seconds of sound per sample handed to the encoder. */
const AUDIO_CHUNK_SEC = 1;

interface Frames {
	next(): Promise<CanvasImageSource | null>;
	close(): void;
}

/**
 * Frames of a video at `times` (seconds of the file), decoded one at a time as next() asks for
 * them: only the sink's small canvas pool is held, whatever the length. Null when unreadable.
 */
async function framesAt(input: Input, times: number[]): Promise<Frames | null> {
	const track = await input.getPrimaryVideoTrack();
	if (!track || !(await track.canDecode())) return null;
	const iterator = new CanvasSink(track, {poolSize: 2}).canvasesAtTimestamps(times);
	return {
		async next() {
			const r = await iterator.next();
			return r.done || !r.value ? null : r.value.canvas;
		},
		close() {
			void iterator.return(undefined);
		},
	};
}

/**
 * Reads one of the app's own media files. The iOS shell serves media (mp4, mp3) without an HTTP
 * status: the body is there but `status` is 0 and `ok` false. A missing file rejects instead.
 */
async function fetchMedia(url: string): Promise<Response> {
	const res = await fetch(url);
	if (!res.ok && res.status !== 0) throw new Error(`${url} ${res.status}`);
	return res;
}

/**
 * The closing clip, fetched whole (it is small) so reading it never depends on the local server
 * answering range requests; null when it cannot be read, and the end goes without it.
 */
async function openClip(url: string, times: number[]): Promise<Frames | null> {
	let input: Input | null = null;
	try {
		const res = await fetchMedia(url);
		input = new Input({source: new BlobSource(await res.blob()), formats: ALL_FORMATS});
		const frames = await framesAt(input, times);
		if (!frames) throw new Error('outro clip unreadable');
		const owned = input;
		return {
			next: () => frames.next(),
			close() {
				frames.close();
				owned.dispose();
			},
		};
	} catch (e) {
		console.warn('[solve-reel] outro clip', e);
		input?.dispose();
		return null;
	}
}

/** The closing sound decoded at `rate`; null when it cannot be read, and the video ends without it. */
async function loadSound(url: string, rate: number): Promise<AudioBuffer | null> {
	try {
		const res = await fetchMedia(url);
		return await new OfflineAudioContext(1, 1, rate).decodeAudioData(await res.arrayBuffer());
	} catch (e) {
		console.warn('[solve-reel] outro sound', e);
		return null;
	}
}

/**
 * The sound of the whole video: the footage's from trimStart for `length` seconds (when it has
 * any), silence under the end, the closing sound at `soundAt` scaled by `gain`, all in seconds
 * of the output.
 */
async function mixSound(track: InputAudioTrack | null, trimStart: number, length: number, total: number, closing: AudioBuffer | null, soundAt: number, gain: number, rate: number, channels: number, signal?: AbortSignal) {
	const frames = Math.round(total * rate);
	const planes = Array.from({length: channels}, () => new Float32Array(frames));
	if (track) {
		const sink = new AudioSampleSink(track);
		for await (const s of sink.samples(trimStart, trimStart + length)) {
			try {
				signal?.throwIfAborted();
				// Where it lands in the output and which of its frames fall inside the trim.
				const at = Math.round((s.timestamp - trimStart) * rate);
				const skip = Math.max(0, -at);
				const count = Math.min(s.numberOfFrames - skip, Math.round(length * rate) - at - skip);
				if (count <= 0) continue;
				for (let c = 0; c < channels; c++) {
					const plane = new Float32Array(count);
					s.copyTo(plane, {planeIndex: Math.min(c, s.numberOfChannels - 1), format: 'f32-planar', frameOffset: skip, frameCount: count});
					planes[c].set(plane, at + skip);
				}
			} finally {
				s.close();
			}
		}
	}
	if (closing) {
		const from = Math.round(soundAt * rate);
		planes.forEach((plane, c) => {
			const src = closing.getChannelData(Math.min(c, closing.numberOfChannels - 1));
			for (let i = 0; i < src.length && from + i < frames; i++) plane[from + i] = Math.max(-1, Math.min(1, plane[from + i] + src[i] * gain));
		});
	}
	return planes;
}

async function feedMixed(sound: AudioSampleSource, planes: Float32Array[], rate: number, signal?: AbortSignal) {
	const channels = planes.length;
	const step = Math.round(AUDIO_CHUNK_SEC * rate);
	for (let at = 0; at < planes[0].length; at += step) {
		signal?.throwIfAborted();
		const n = Math.min(step, planes[0].length - at);
		const data = new Float32Array(n * channels);
		planes.forEach((plane, c) => data.set(plane.subarray(at, at + n), c * n));
		const s = new AudioSample({data, format: 'f32-planar', numberOfChannels: channels, sampleRate: rate, timestamp: at / rate});
		try {
			await sound.add(s);
		} finally {
			s.close();
		}
	}
	sound.close();
}

/** The footage's sound as it is, not encoded again (no AAC encoder: iOS before 26). */
async function feedCopied(sound: EncodedAudioPacketSource, track: InputAudioTrack, trimStart: number, trimEnd: number, signal?: AbortSignal) {
	const sink = new EncodedPacketSink(track);
	const first = await sink.getPacket(trimStart);
	let meta: EncodedAudioChunkMetadata | undefined = {decoderConfig: (await track.getDecoderConfig()) ?? undefined};
	if (first) {
		for await (const packet of sink.packets(first)) {
			signal?.throwIfAborted();
			if (packet.timestamp >= trimEnd) break;
			// A packet starting before the trim would land before the video starts.
			if (packet.timestamp < trimStart) continue;
			await sound.add(packet.clone({timestamp: packet.timestamp - trimStart}), meta);
			meta = undefined;
		}
	}
	sound.close();
}

async function compose(p: ComposeParams): Promise<Blob> {
	p.signal?.throwIfAborted();
	const input = p.blob ? new Input({source: new BlobSource(p.blob), formats: [MP4, QTFF]}) : null;
	const output = new Output({format: new Mp4OutputFormat({fastStart: 'in-memory'}), target: new BufferTarget()});
	const stop = () => {
		if (output.state !== 'canceled' && output.state !== 'finalized') void output.cancel();
	};
	p.signal?.addEventListener('abort', stop);
	const open: Frames[] = [];
	try {
		let trimEnd = p.trimEnd;
		if (input) {
			const video = await input.getPrimaryVideoTrack();
			if (!video) throw new Error('no video track');
			// The file can end a little before the wall clock says: never read past its last frame.
			trimEnd = Math.min(trimEnd, await video.computeDuration());
		}
		// The footage on a 30 fps grid; the end starts right after its last frame, on one clock
		// for the picture and the sound.
		const footageTimes: number[] = [];
		for (let k = 0; p.trimStart + k / FPS < trimEnd; k++) footageTimes.push(p.trimStart + k / FPS);
		// Each slot takes the last camera frame before its middle, not its start: a phone camera's
		// frames land a few ms either side of the grid, and read at the grid's own points one
		// arriving just late showed the frame before twice and skipped itself.
		const readTimes = footageTimes.map((t) => Math.min(t + 0.5 / FPS, trimEnd));
		const footageSec = footageTimes.length / FPS;
		const endFrames = Math.round(p.endSec * FPS);
		const totalFrames = footageTimes.length + endFrames;

		const canvas = document.createElement('canvas');
		canvas.width = p.width;
		canvas.height = p.height;
		const g = canvas.getContext('2d')!;
		const picture = new CanvasSource(canvas, {
			codec: 'avc',
			bitrate: p.bitrate,
			keyFrameInterval: KEY_FRAME_SEC,
			// Safari encodes the canvas in limited range but reports the canvas's own full range, and
			// the file would carry that label: players that honour it show the video washed out.
			onEncodedPacket: (_packet, meta) => {
				const config = meta?.decoderConfig;
				if (config?.colorSpace?.fullRange) config.colorSpace = {...config.colorSpace, fullRange: false};
			},
		});
		output.addVideoTrack(picture, {frameRate: FPS});

		// The closing sound needs the sound encoded again. Where the device has no AAC encoder (iOS
		// before 26) the footage's sound is copied as it is and the video ends without it.
		const audio = input ? await input.getPrimaryAudioTrack() : null;
		const rate = audio?.sampleRate || 48000;
		const channels = Math.min(2, audio?.numberOfChannels || 1);
		const mix = (await canEncodeAudio('aac', {numberOfChannels: channels, sampleRate: rate})) && (!audio || (await audio.canDecode()));
		const mixed = mix ? new AudioSampleSource({codec: 'aac', bitrate: AUDIO_BITRATE}) : null;
		const copied = !mix && audio ? new EncodedAudioPacketSource('aac') : null;
		if (mixed) output.addAudioTrack(mixed);
		else if (copied) output.addAudioTrack(copied);
		await output.start();

		const sound = mixed
			? (p.soundUrl ? loadSound(p.soundUrl, rate) : Promise.resolve(null))
					.then((closing) => mixSound(audio, p.trimStart, footageSec, footageSec + p.endSec, closing, footageSec + p.soundSec, p.soundGain, rate, channels, p.signal))
					.then((planes) => {
						if (p.clicks) addClicks(planes, p.clicks.map((t) => t - p.trimStart), rate);
						return feedMixed(mixed, planes, rate, p.signal);
					})
			: copied
				? feedCopied(copied, audio!, p.trimStart, p.trimStart + footageSec, p.signal)
				: Promise.resolve();
		// A cancel can end the picture first; the sound's own rejection is then expected.
		sound.catch(() => {});

		const drawPicture = async () => {
			const footage = input ? await framesAt(input, readTimes) : null;
			if (input && !footage) throw new Error('footage unreadable');
			if (footage) open.push(footage);
			let frame = 0;
			let source: CanvasImageSource | null = null;
			for (const t of footageTimes) {
				await p.hold?.();
				p.signal?.throwIfAborted();
				source = (await footage?.next()) ?? source;
				if (source || !footage) p.drawFrame(g, source, t);
				// Waits for the encoder to take it: no more than a frame or two is ever held.
				await picture.add(frame / FPS, 1 / FPS);
				frame++;
				p.onProgress?.(frame / totalFrames);
			}
			// The end fades in over the footage's last frame: a copy, the sink reuses its canvases.
			let last: HTMLCanvasElement | null = null;
			if (footage) {
				last = document.createElement('canvas');
				const size = source as HTMLCanvasElement | null;
				last.width = size?.width || p.width;
				last.height = size?.height || p.height;
				if (source) last.getContext('2d')!.drawImage(source, 0, 0);
				footage.close();
			}

			const firstClip = Math.ceil(p.outroSec * FPS - 1e-6);
			const clipTimes = Array.from({length: Math.max(0, endFrames - firstClip)}, (_, k) => (firstClip + k) / FPS - p.outroSec);
			const clip = p.outroUrl && clipTimes.length ? await openClip(p.outroUrl, clipTimes) : null;
			if (clip) open.push(clip);
			for (let i = 0; i < endFrames; i++) {
				await p.hold?.();
				p.signal?.throwIfAborted();
				const outro = clip && i >= firstClip ? await clip.next() : null;
				p.drawEnd(g, last, i / FPS, outro);
				await picture.add(footageSec + i / FPS, 1 / FPS);
				frame++;
				p.onProgress?.(frame / totalFrames);
			}
			picture.close();
		};
		await Promise.all([drawPicture(), sound]);
		p.signal?.throwIfAborted();
		await output.finalize();
		return new Blob([output.target.buffer!], {type: 'video/mp4'});
	} finally {
		p.signal?.removeEventListener('abort', stop);
		// A failure part way leaves the encoders open: cancelling closes them.
		stop();
		open.forEach((f) => f.close());
		input?.dispose();
	}
}

const composer: SolveReelComposer = {compose};
(window as any).__zktSolveReel = composer;
