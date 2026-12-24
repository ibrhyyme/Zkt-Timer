import { codecCandidates, fromB64 } from '../phone/wire';
import { ClipFile, removeOldTemps } from './clip_file';
import type { ClipError, ClipMessage, ClipReply } from './messages';
import { ClipConfig, ClipPacket, PacketRing } from './packets';

/**
 * Writes the solve clips (recorder.ts) in a worker of its own, so neither the page nor the timer
 * waits for an encoder or a disk. A phone's frames are stored as they arrived; the computer's
 * camera is encoded here, and only while the page asks for it (hands on the pads, a solve).
 */

// The last seconds before a solve.
const RING_US = 6e6;
// How long a clip goes on after the stop was confirmed.
const TAIL_US = 1e6;
const TAIL_TIMEOUT_MS = 1500;
const KEY_EVERY_US = 1e6;
// Frames the encoder may hold: more would keep the camera's own buffers from it.
const MAX_ENCODE_QUEUE = 8;

interface Clip {
	file: ClipFile | null;
	rotation: number;
	endTs: number | null;
	/** No more frames: the tail is complete or the picture stopped. */
	closed: boolean;
	save: { day: string; name: string } | null;
	timer: ReturnType<typeof setTimeout> | null;
}

const ctx: any = self;
let dir: FileSystemDirectoryHandle | null = null;
const ring = new PacketRing(RING_US);
const clips = new Map<number, Clip>();
const finishing = new Set<Promise<void>>();
let phoneConfig: ClipConfig | null = null;

function reply(m: ClipReply): void {
	ctx.postMessage(m);
}

function errorOf(e: any): ClipError {
	switch (e?.name) {
		case 'NotAllowedError':
		case 'SecurityError':
			return 'permission';
		case 'NotFoundError':
			return 'missing';
		case 'QuotaExceededError':
			return 'disk_full';
		default:
			return 'write';
	}
}

// ---------- clips ----------

function drop(id: number, clip: Clip): void {
	clips.delete(id);
	if (clip.timer) clearTimeout(clip.timer);
	if (clip.file) track(clip.file.discard());
}

function track(work: Promise<void>): void {
	const p = work.catch(() => {}).then(() => {
		finishing.delete(p);
	});
	finishing.add(p);
}

function write(id: number, clip: Clip, p: ClipPacket): void {
	if (!clip.file) {
		if (!p.key || !dir) return;
		clip.file = new ClipFile(dir, p, clip.rotation, (e) => {
			if (clips.get(id) !== clip) return;
			drop(id, clip);
			reply({ type: 'failed', id, error: errorOf(e) });
		});
	}
	clip.file.push(p);
	if (clip.endTs !== null && p.ts >= clip.endTs) close(id, clip);
}

function onPacket(p: ClipPacket): void {
	if (!ring.push(p)) return;
	clips.forEach((clip, id) => {
		if (!clip.closed) write(id, clip, p);
	});
}

function close(id: number, clip: Clip): void {
	clip.closed = true;
	if (clip.timer) clearTimeout(clip.timer);
	clip.timer = null;
	if (clip.save) finish(id, clip, clip.save);
}

function finish(id: number, clip: Clip, save: { day: string; name: string }): void {
	clips.delete(id);
	if (!clip.file) {
		reply({ type: 'failed', id, error: 'encoder' });
		return;
	}
	track(
		clip.file.finish(save.day, save.name).then(
			(name) => reply({ type: 'saved', id, name }),
			(e) => reply({ type: 'failed', id, error: errorOf(e) })
		)
	);
}

function end(id: number, clip: Clip): void {
	if (clip.endTs !== null || clip.closed) return;
	clip.endTs = (ring.lastTs ?? 0) + TAIL_US;
	clip.timer = setTimeout(() => close(id, clip), TAIL_TIMEOUT_MS);
}

/** The picture stopped or became another one: what is being recorded ends here. */
function cut(): void {
	ring.clear();
	clips.forEach((clip, id) => {
		if (!clip.closed) close(id, clip);
	});
}

// ---------- the computer's camera ----------

let captureSeq = 0;
let reader: ReadableStreamDefaultReader<any> | null = null;
// Wall clock minus the camera's clock, by the least delayed frame.
let cameraOffset: number | null = null;

async function pickEncoder(w: number, h: number, fps: number): Promise<any | null> {
	for (const codec of codecCandidates(w, h, fps, true)) {
		if (!codec.startsWith('avc1')) continue;
		const conf: any = {
			codec,
			width: w,
			height: h,
			framerate: fps,
			bitrate: Math.min(16e6, Math.round(w * h * fps * 0.11)),
			latencyMode: 'realtime',
			hardwareAcceleration: 'prefer-hardware',
			avc: { format: 'avc' },
		};
		if ((await ctx.VideoEncoder.isConfigSupported(conf)).supported) return conf;
	}
	return null;
}

async function capture(readable: ReadableStream, fps: number): Promise<void> {
	const mine = ++captureSeq;
	cameraOffset = null;
	const r: ReadableStreamDefaultReader<any> = readable.getReader();
	reader = r;
	let encoder: any = null;
	let config: ClipConfig | null = null;
	let seq = 0;
	let lastKey = -Infinity;
	let broken = false;
	let frame: any = null;
	const fail = () => {
		if (broken) return;
		broken = true;
		reply({ type: 'failed', id: null, error: 'encoder' });
	};
	try {
		for (;;) {
			const { value, done } = await r.read();
			if (done) break;
			frame = value;
			if (mine !== captureSeq || broken) break;
			const offset = Date.now() - frame.timestamp / 1000;
			if (cameraOffset === null || offset < cameraOffset) cameraOffset = offset;
			if (!encoder) {
				// H264 takes even sizes only.
				const w = frame.displayWidth & ~1;
				const h = frame.displayHeight & ~1;
				const conf = await pickEncoder(w, h, fps);
				if (!conf) {
					fail();
					break;
				}
				encoder = new ctx.VideoEncoder({
					output: (chunk: any, md: any) => {
						const d = md?.decoderConfig;
						if (d) config = { codec: d.codec, width: w, height: h, description: d.description ? new Uint8Array(d.description) : null };
						if (!config || mine !== captureSeq) return;
						const data = new Uint8Array(chunk.byteLength);
						chunk.copyTo(data);
						onPacket({ ts: chunk.timestamp, key: chunk.type === 'key', seq: seq++, data, config });
					},
					error: fail,
				});
				encoder.configure(conf);
			}
			if (encoder.state === 'configured' && encoder.encodeQueueSize < MAX_ENCODE_QUEUE) {
				const keyFrame = frame.timestamp - lastKey >= KEY_EVERY_US;
				if (keyFrame) lastKey = frame.timestamp;
				encoder.encode(frame, { keyFrame });
			}
			frame.close();
			frame = null;
		}
		if (mine === captureSeq && encoder?.state === 'configured') await encoder.flush();
	} catch (e) {
		fail();
	}
	frame?.close();
	if (encoder && encoder.state !== 'closed') encoder.close();
	r.cancel().catch(() => {});
	// The camera went away by itself; captureStop has done this already.
	if (mine === captureSeq) cut();
}

function captureStop(): void {
	captureSeq++;
	reader?.cancel().catch(() => {});
	reader = null;
	cut();
}

// ---------- messages ----------

function start(m: Extract<ClipMessage, { type: 'start' }>): void {
	const clip: Clip = { file: null, rotation: m.rotation, endTs: null, closed: false, save: null, timer: null };
	clips.set(m.id, clip);
	let at: number | null = null;
	if (m.seq !== null) at = ring.tsOf(m.seq);
	else if (cameraOffset !== null) at = (m.epoch - cameraOffset) * 1000;
	for (const p of ring.from((at ?? ring.lastTs ?? 0) - m.leadMs * 1000)) write(m.id, clip, p);
}

ctx.onmessage = (e: MessageEvent<ClipMessage>) => {
	const m = e.data;
	switch (m.type) {
		case 'folder':
			dir = m.dir;
			removeOldTemps(dir).catch(() => {});
			return;
		case 'capture':
			capture(m.readable, m.fps);
			return;
		case 'captureStop':
			captureStop();
			return;
		case 'config':
			phoneConfig = {
				codec: m.config.codec,
				width: m.config.codedWidth || 0,
				height: m.config.codedHeight || 0,
				description: m.config.description ? fromB64(m.config.description) : null,
			};
			// Another picture size cannot go on in the same track.
			clips.forEach((clip, id) => {
				if (!clip.closed && clip.file && !clip.file.takes(phoneConfig!)) close(id, clip);
			});
			return;
		case 'packet':
			if (phoneConfig) onPacket({ ts: m.tsUs, key: m.key, seq: m.seq, data: m.data, config: phoneConfig });
			return;
		case 'reset':
			phoneConfig = null;
			cut();
			return;
		case 'start':
			start(m);
			return;
		case 'close':
			clips.forEach((clip, id) => {
				if (clip.save) close(id, clip);
				else drop(id, clip);
			});
			captureStop();
			Promise.all(Array.from(finishing)).then(() => ctx.close());
			return;
	}
	const clip = clips.get(m.id);
	if (!clip) return;
	if (m.type === 'end') end(m.id, clip);
	else if (m.type === 'discard') drop(m.id, clip);
	else if (m.type === 'save') {
		clip.save = { day: m.day, name: m.name };
		end(m.id, clip);
		if (clip.closed) finish(m.id, clip, clip.save);
	}
};
