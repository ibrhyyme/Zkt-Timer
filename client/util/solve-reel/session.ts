import {useSyncExternalStore} from 'react';
import {shareImage} from '../save-file';
import {saveVideoToGallery, SaveVideoResult} from '../media-saver';
import {countReel} from './count';
import {gyroSamplesBetween} from '../smart_cube/gyro_recorder';
import {arm, disarm, Facing, markSolveStart, takeSolveRecording, cancelSolve, recorderSupported} from './recorder';
import {findTurnOnset} from './audio_anchor';
import {loadComposer} from './compose';
import {makeReelVideo, ReelSolve} from './make_reel';

export interface ReelState {
	armed: boolean;
	arming: boolean;
	silent: boolean;
	facing: Facing;
	error: 'denied' | 'unsupported' | 'failed' | null;
	solving: boolean;
	/** Make a video of every solve; off, a solve only offers one and makeReel() starts it. */
	auto: boolean;
	job: null | {status: 'offered' | 'recording' | 'composing' | 'ready' | 'failed'; progress: number; blob?: Blob; pro?: boolean; saved?: boolean};
	/** The job was thrown away and can still be brought back with undoDiscard() for UNDO_MS; its work waits meanwhile. */
	discarded: boolean;
}

export type {ReelSolve} from './make_reel';

const IDLE_OFF_MS = 5 * 60 * 1000;
// Seconds of video before the start, and of footage kept after the stop (owner, 2026-12-21:
// the video should not cut the moment the cube is solved).
const PRE_ROLL_SEC = 2;
const POST_ROLL_SEC = 1.8;
const TAIL_MS = 2000;
// Where the start lands when the turn's click is not found in the sound.
const DEFAULT_LAG_SEC = 0.15;
/** How long a thrown away video can be brought back. */
export const UNDO_MS = 5000;

const AUTO_KEY = 'zkt_solve_reel_auto';

function readAuto(): boolean {
	try {
		return localStorage.getItem(AUTO_KEY) === '1';
	} catch {
		return false;
	}
}

let state: ReelState = {armed: false, arming: false, silent: false, facing: 'user', error: null, solving: false, auto: readAuto(), job: null, discarded: false};
const listeners = new Set<() => void>();
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let jobId = 0;
// Stops the running job's video work; replaced with each job.
let jobAbort: AbortController | null = null;
let discardTimer: ReturnType<typeof setTimeout> | null = null;
// Pending while a thrown away video can still come back: the job waits on it, so scrambling for
// the next solve has the phone to itself.
let hold: Gate | null = null;
// Pending while a solve's video is offered and not asked for: the footage waits, nothing is made.
let offer: Gate | null = null;
// Wall-clock time the timer started; the recording is stamped on the same clock.
let solveStartWall: number | null = null;

interface Gate {
	done: Promise<void>;
	release: () => void;
}

function gate(): Gate {
	let release = () => {};
	const done = new Promise<void>((resolve) => (release = resolve));
	return {done, release};
}

function set(patch: Partial<ReelState>) {
	state = {...state, ...patch};
	listeners.forEach((l) => l());
}

export function useReelState(): ReelState {
	return useSyncExternalStore(
		(l) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
		() => state,
		() => state
	);
}

export function reelAvailable(): boolean {
	return typeof window !== 'undefined' && recorderSupported();
}

function touchIdle() {
	if (idleTimer) clearTimeout(idleTimer);
	idleTimer = setTimeout(() => {
		if (!state.solving) stopCamera();
	}, IDLE_OFF_MS);
}

/** Turns the camera on. Resolves with what went wrong, or null. */
export async function startReel(facing: Facing = state.facing): Promise<ReelState['error']> {
	if (state.arming) return null;
	set({arming: true, error: null, facing});
	// Lost mid solve: `solving` stays on, and reelSolveEnded shows that no video came of it.
	const r = await arm(facing, () => set({armed: false}));
	if (r.cancelled) return null;
	set({arming: false, armed: r.ok, silent: !!r.silent, error: r.ok ? null : r.error || 'failed'});
	if (!r.ok) return state.error;
	touchIdle();
	// Fetch the composer while the user inspects and solves, so the bar moves as soon as the solve ends.
	void loadComposer().catch(() => {});
	return null;
}

/** Drops the current job for good: its video work stops and a pending discard settles. */
function endJob() {
	jobId++;
	jobAbort?.abort();
	jobAbort = null;
	offer?.release();
	offer = null;
	settleDiscard();
}

/** Ends the undo window; a job waiting on it goes on (or stops, when it was aborted first). */
function settleDiscard() {
	if (discardTimer) clearTimeout(discardTimer);
	discardTimer = null;
	hold?.release();
	hold = null;
}

/**
 * Turns the camera off. A video ready or being made stays until the user drops it or the next
 * solve starts: the cube going to sleep or the idle switch-off must not take it away.
 */
export function stopCamera() {
	if (idleTimer) clearTimeout(idleTimer);
	idleTimer = null;
	solveStartWall = null;
	disarm();
	set({arming: false, armed: false, solving: false});
}

/** Turns the camera off and drops the video. */
export function stopReel() {
	stopCamera();
	endJob();
	set({job: null, discarded: false});
}

export function flipCamera() {
	return startReel(state.facing === 'user' ? 'environment' : 'user');
}

export function reelSolveStarted(wallMs: number) {
	endJob();
	set({solving: state.armed, job: null, discarded: false});
	if (!state.armed) return;
	solveStartWall = wallMs;
	markSolveStart(wallMs);
}

export function reelSolveAbandoned() {
	solveStartWall = null;
	set({solving: false});
	if (!state.armed) return;
	cancelSolve();
	touchIdle();
}

async function decodeLag(blob: Blob, expectedSec: number): Promise<number | null> {
	try {
		// Offline: it only decodes, and unlike a live context there is nothing to leave open on a failure.
		const buf = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer());
		const onset = findTurnOnset(buf.getChannelData(0), buf.sampleRate, expectedSec + 0.1);
		if (onset === null) return null;
		const lag = onset - expectedSec;
		return lag > -0.2 && lag < 0.6 ? lag : null;
	} catch {
		return null;
	}
}

export async function reelSolveEnded(solve: ReelSolve) {
	if (!state.armed) {
		// The camera went away during the solve.
		if (state.solving) set({solving: false, job: {status: 'failed', progress: 0}});
		return;
	}
	endJob();
	const id = jobId;
	const abort = (jobAbort = new AbortController());
	// Turn stamps are on the cube driver's clock (performance.now on some cubes), not the wall
	// clock the recording uses: only their spacing is used, the start comes from the timer.
	const startWall = solveStartWall ?? Date.now() - solve.timeMs;
	solveStartWall = null;
	if (!state.auto) offer = gate();
	set({solving: false, job: {status: state.auto ? 'recording' : 'offered', progress: 0}});
	touchIdle();

	try {
		const rec = await takeSolveRecording(TAIL_MS);
		// Read now: the recorder's buffer moves on while the video waits to be asked for.
		const gyro = gyroSamplesBetween(startWall - 2000, startWall + solve.timeMs + TAIL_MS + 500);
		await offer?.done;
		await hold?.done;
		if (id !== jobId) return;
		if (!rec) throw new Error('no recording');
		set({job: {status: 'composing', progress: 0}});
		const expected = (startWall - rec.startedAt) / 1000;
		const lag = state.silent ? null : await decodeLag(rec.blob, expected);
		const startSec = expected + (lag ?? DEFAULT_LAG_SEC);
		const trimStart = Math.max(0, startSec - PRE_ROLL_SEC);
		const trimEnd = Math.min(rec.lengthSec, startSec + solve.timeMs / 1000 + POST_ROLL_SEC);
		console.debug('[solve-reel]', {expected, lag, trimStart, trimEnd, length: rec.lengthSec});

		const blob = await makeReelVideo(solve, {
			footage: {blob: rec.blob, startSec, trimStart, trimEnd},
			gyro: gyro.map((g) => ({...g, t: g.t - startWall})),
			onProgress: (p) => {
				if (id === jobId) set({job: {status: 'composing', progress: p}});
			},
			hold: () => hold && hold.done,
			signal: abort.signal,
		});
		if (id !== jobId) return;
		set({job: {status: 'ready', progress: 1, blob, pro: solve.isPro}});
	} catch (e) {
		if (abort.signal.aborted) return;
		console.warn('[solve-reel] failed', e);
		if (id === jobId) set({job: {status: 'failed', progress: 0}});
	}
}

/** Makes the video the last solve offered. */
export function makeReel() {
	if (state.job?.status !== 'offered') return;
	set({job: {status: 'recording', progress: 0}});
	offer?.release();
	offer = null;
}

/** Remembers on this device whether every solve gets a video; turned on, a waiting offer is taken. */
export function setReelAuto(auto: boolean) {
	try {
		localStorage.setItem(AUTO_KEY, auto ? '1' : '0');
	} catch {
		// Storage full or blocked: the choice lasts for this visit only.
	}
	set({auto});
	if (auto) makeReel();
}

function reelFileName(): string {
	return `zkt-timer-${Date.now()}.mp4`;
}

export async function shareReel() {
	const blob = state.job?.blob;
	if (!blob) return;
	const result = await shareImage(blob, reelFileName());
	if (result === 'shared') countReel('shared');
	else if (result === 'downloaded') countReel('saved');
}

export async function saveReel(): Promise<SaveVideoResult | null> {
	const blob = state.job?.blob;
	if (!blob) return null;
	const result = await saveVideoToGallery(blob, reelFileName());
	// A browser download is the save there (Android shows it in the gallery).
	if (result === 'saved' || result === 'downloaded') {
		countReel('saved');
		// Kept with the video, so it still reads saved after a discard and undo.
		if (state.job?.blob === blob) set({job: {...state.job, saved: true}});
	} else if (result === 'shared') countReel('shared');
	return result;
}

/** Hides the video and holds its work; it is dropped after UNDO_MS unless undoDiscard() brings it back. */
export function discardReel() {
	if (!state.job || state.discarded) return;
	set({discarded: true});
	hold = gate();
	discardTimer = setTimeout(() => {
		endJob();
		set({job: null, discarded: false});
	}, UNDO_MS);
}

/** Brings back a discarded video where it stood: the work goes on, or it is ready. */
export function undoDiscard() {
	if (!state.discarded) return;
	settleDiscard();
	set({discarded: false});
}
