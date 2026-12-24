import {Capacitor, registerPlugin} from '@capacitor/core';
import {isNative} from './platform';
import {resourceUri} from './storage';

interface NativeAudioPlugin {
	preload(options: {assetId: string; fileName: string}): Promise<void>;
	play(options: {assetId: string; rate?: number}): Promise<void>;
}

// iOS keeps the hand-written AVAudioPlayer plugin (ios/App/App/NativeAudioPlugin.swift).
// It works and is tuned, so it is deliberately left alone.
const NativeAudio =
	isNative() && Capacitor.getPlatform() === 'ios' ? registerPlugin<NativeAudioPlugin>('NativeAudio') : null;

/** Asset IDs that are ready to play through whichever path this platform uses. */
const loadedAssets = new Set<string>();

const ASSET_IDS = ['8_sec', '12_sec', 'success'];

/*
 * Everywhere except iOS the sounds go through the Web Audio API rather than `new
 * Audio(src)`.
 *
 * The old path constructed an Audio element at the moment the sound was needed, so the
 * file was fetched and decoded inside the 100ms inspection tick — on Android that
 * showed up as a variable 100-300ms delay on the 8 and 12 second calls, which are
 * WCA-timed and cannot drift. Here each clip is fetched and decoded once at boot and
 * kept as a ready AudioBuffer; playing it is then just wiring a source node, which
 * starts in single-digit milliseconds.
 *
 * `@capacitor-community/native-audio` was the other candidate and was rejected: its
 * API has no playback rate (only volume), and these clips are played at 2.3x.
 */
type AudioContextConstructor = typeof AudioContext;

let audioContext: AudioContext | null = null;
const buffers = new Map<string, AudioBuffer>();

function getAudioContextConstructor(): AudioContextConstructor | null {
	if (typeof window === 'undefined') return null;
	return window.AudioContext || (window as any).webkitAudioContext || null;
}

function getAudioContext(): AudioContext | null {
	if (audioContext) return audioContext;

	const Ctor = getAudioContextConstructor();
	if (!Ctor) return null;

	try {
		audioContext = new Ctor();
	} catch (e) {
		console.warn('[NativeAudio] AudioContext unavailable:', e);
		return null;
	}

	// Autoplay policy: a context created before any user gesture starts suspended.
	// Resuming on the first interaction means the first inspection call is not the
	// one that pays for unlocking it.
	if (audioContext.state === 'suspended' && typeof document !== 'undefined') {
		const unlock = () => {
			audioContext
				?.resume()
				.then(warmUp)
				.catch(() => {});
		};
		document.addEventListener('pointerdown', unlock, {once: true});
		document.addEventListener('keydown', unlock, {once: true});
	} else {
		warmUp();
	}

	return audioContext;
}

/**
 * Plays one silent frame so the audio pipeline is fully spun up before a real sound
 * needs it.
 *
 * Resuming the context is not the whole cost: on Android the first buffer sent to the
 * output device also has to open the hardware stream, which is tens of milliseconds
 * that land on whichever sound plays first. Spending them on silence, at the moment
 * the user touches the screen, keeps them off the inspection calls.
 */
function warmUp(): void {
	const ctx = audioContext;
	if (!ctx) return;

	try {
		const source = ctx.createBufferSource();
		source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
		const gain = ctx.createGain();
		gain.gain.value = 0;
		source.connect(gain);
		gain.connect(ctx.destination);
		source.start(0);
	} catch (e) {
		// Warm-up is an optimisation; a failure here changes nothing else.
	}
}

async function preloadWebAudio(): Promise<void> {
	const ctx = getAudioContext();
	if (!ctx) return;

	await Promise.all(
		ASSET_IDS.map(async (id) => {
			try {
				const response = await fetch(resourceUri(`/audio/${id}.mp3`));
				const encoded = await response.arrayBuffer();
				// decodeAudioData is callback-based in older WebKit; the promise form is
				// what every engine this app targets implements.
				const buffer = await ctx.decodeAudioData(encoded);
				buffers.set(id, buffer);
				loadedAssets.add(id);
			} catch (e) {
				console.warn(`[NativeAudio] decode failed: ${id}`, e);
			}
		})
	);
}

function preloadIos(): void {
	for (const id of ASSET_IDS) {
		NativeAudio.preload({assetId: id, fileName: id})
			.then(() => {
				loadedAssets.add(id);
				console.log(`[NativeAudio] preloaded: ${id}`);
			})
			.catch((e) => {
				console.warn(`[NativeAudio] preload failed: ${id}`, e);
			});
	}
}

export function preloadTimerSounds(): void {
	if (NativeAudio) {
		preloadIos();
		return;
	}

	preloadWebAudio().catch((e) => {
		console.warn('[NativeAudio] web audio preload failed:', e);
	});
}

/*
 * Clips outside the fixed timer set (the shortcut hint's voice lines): loaded on first
 * use, then played through the same two paths as the timer sounds, so they behave the
 * same on a phone. iOS: the AVAudioPlayer plugin (.ambient + .mixWithOthers), which keeps
 * the user's music playing and honours the silent switch. It reads from the app bundle
 * (ios/App/App/audio/, a folder reference), so a clip added there only exists from the
 * next native build on; until then preload rejects and the clip stays silent, never
 * falling back to web audio, which would cut the music off. Elsewhere: a decoded
 * AudioBuffer on the shared, gesture-unlocked context.
 */
const clipFailed = new Set<string>();
const clipLoading = new Map<string, Promise<boolean>>();

function loadClip(assetId: string, webPath: string, iosFileName: string): Promise<boolean> {
	if (loadedAssets.has(assetId)) return Promise.resolve(true);
	if (clipFailed.has(assetId)) return Promise.resolve(false);
	const pending = clipLoading.get(assetId);
	if (pending) return pending;

	const load = (async () => {
		try {
			if (NativeAudio) {
				await NativeAudio.preload({assetId, fileName: iosFileName});
			} else {
				const ctx = getAudioContext();
				if (!ctx) throw new Error('no audio context');
				const response = await fetch(resourceUri(webPath));
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				buffers.set(assetId, await ctx.decodeAudioData(await response.arrayBuffer()));
			}
			loadedAssets.add(assetId);
			return true;
		} catch (e) {
			clipFailed.add(assetId);
			return false;
		} finally {
			clipLoading.delete(assetId);
		}
	})();
	clipLoading.set(assetId, load);
	return load;
}

/** Warms a set of clips (decode or native preload) so the first play has no wait. */
export function preloadClips(clips: {assetId: string; webPath: string; iosFileName: string}[]): void {
	for (const c of clips) void loadClip(c.assetId, c.webPath, c.iosFileName);
}

/** Loads the clip if needed and plays it. Resolves false when it could not play. */
export async function playClip(assetId: string, webPath: string, iosFileName: string): Promise<boolean> {
	if (!(await loadClip(assetId, webPath, iosFileName))) return false;
	return playNativeSound(assetId);
}

/**
 * Whether a sound started now is heard now. A context still waiting for the first gesture is
 * asked to resume; a cue tied to its moment is skipped then, not queued to be heard late.
 */
export function audioAwake(): boolean {
	const ctx = getAudioContext();
	if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
	return ctx?.state === 'running';
}

/** A short click, made on the shared context: no file to load. Web only. */
export function playTick(): void {
	const ctx = audioContext;
	if (!ctx) return;

	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	const at = ctx.currentTime;
	osc.type = 'triangle';
	osc.frequency.value = 1800;
	gain.gain.setValueAtTime(0.5, at);
	gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
	osc.connect(gain);
	gain.connect(ctx.destination);
	osc.start(at);
	osc.stop(at + 0.05);
}

/** Plays a preloaded sound. Returns false when the caller must fall back to `new Audio()`. */
export function playNativeSound(assetId: string, rate?: number): boolean {
	if (!loadedAssets.has(assetId)) return false;

	if (NativeAudio) {
		NativeAudio.play({assetId, rate}).catch((e) => {
			console.warn(`[NativeAudio] play failed: ${assetId}`, e);
		});
		return true;
	}

	const ctx = audioContext;
	const buffer = buffers.get(assetId);
	if (!ctx || !buffer) return false;

	try {
		// A source node is single use, so one is created per play.
		const source = ctx.createBufferSource();
		source.buffer = buffer;
		if (rate) {
			source.playbackRate.value = rate;
		}
		source.connect(ctx.destination);

		// Still suspended (no gesture yet, or the OS suspended it in the background):
		// resume and start anyway. Context time is frozen while suspended, so the clip
		// resumes from its beginning rather than losing its opening.
		if (ctx.state === 'suspended') {
			ctx.resume().catch(() => {});
		}

		source.start(0);
		return true;
	} catch (e) {
		console.warn(`[NativeAudio] play failed: ${assetId}`, e);
		return false;
	}
}
