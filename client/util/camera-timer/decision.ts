// Pure rules of the Kamera Timer: what a start or stop from the brain does to the timer, how a
// frame time becomes a wall-clock time, and which camera problems the user is told about.
// No store, no React, no DOM: table-driven tests in __tests__/decision.test.ts.

import type { StartBlockReason } from '../magnet-start/start_guard';

/** Events the brain reports (times are frame capture times, performance.now() ms). */
export type PadEventType = 'ready' | 'start' | 'stop' | 'abort' | 'disarm' | 'idle';

export interface PadEvent {
	type: PadEventType;
	/** start: the backdated lift onset. stop: the backdated moment both hands were back. */
	t: number;
	frame: number;
	/** The frame that confirmed the event. */
	at?: number;
	atFrame?: number;
	/**
	 * stop and abort: t - start.t, the solve time the camera measured. An abort is a "solve"
	 * shorter than the brain's minimum: a hand twitched off its pad and came back.
	 */
	timeMs?: number;
	via?: string;
}

export type PadState = 'idle' | 'ready' | 'solving' | 'stopped';

export interface PadPoint {
	x: number;
	y: number;
	scale: number;
}

export interface BrainSnap {
	state: PadState;
	startT: number | null;
	/** While the hands sit in the stop pose but the stop is not confirmed: the time it will get. */
	pendingStopT: number | null;
	armMs: number;
	stopRunMs: number;
	pads: PadPoint[] | null;
	palms: PadPoint[];
	/** While solving: one hand rests on its pad and the user's other one is nowhere in the picture. Not from an older brain. */
	missingHand?: 'left' | 'right' | null;
}

/**
 * A frame's capture time (performance.now() time base) on the wall clock the timer uses
 * (Date.now(), timeStartedAt). The timer is started from this, so neither the model's
 * processing time nor the confirmation frames enter the solve time.
 */
export function captureToEpoch(t: number, timeOrigin: number): number {
	return Math.round(timeOrigin + t);
}

/**
 * A frame during the running solve on the same wall clock: as long after timeStartedAt as the
 * frame was captured after the solve's first one. However the two clocks move against each
 * other meanwhile, the frozen digits and the end of the solve agree with the measured time.
 */
export function solveFrameToEpoch(t: number, solveStartT: number, timeStartedAt: number): number {
	return timeStartedAt + (t - solveStartT);
}

/** Never start from an onset older than the touch path accepts (events.ts startTimer). */
export const MAX_ONSET_AGE_MS = 2000;

/**
 * How long the inspection DNF waits for the camera while it runs: the brain reports a lift some
 * time after its onset. A lift before the deadline that is confirmed after it is a valid start
 * (+2), as on a StackMat.
 */
export const CAMERA_DNF_GRACE_MS = 1000;

export interface CameraTimerSide {
	/** The cube check found another scramble on the pads. */
	scrambleRefused?: boolean;
	guard: StartBlockReason | null;
	solving: boolean;
	inInspection: boolean;
	dnfTime: boolean;
	inspectionEnabled: boolean;
	/** inspection_except_bld on a blind subset: no inspection, straight to the solve. */
	exceptBld: boolean;
	inspectionStartedAt: number | null;
	inspectionDelayMs: number;
	now: number;
}

export type CameraStartAction =
	| { kind: 'none'; reason: StartBlockReason | 'solving' | 'stale' | 'dnf' | 'scramble' }
	| { kind: 'startInspection'; onset: number }
	| { kind: 'startTimer'; onset: number; addTwo?: boolean };

/** A hand left its pad (brain 'start' event, onset already on the wall clock). */
export function decideOnCameraStart(c: CameraTimerSide, onset: number): CameraStartAction {
	if (c.solving) return { kind: 'none', reason: 'solving' };
	if (c.guard) return { kind: 'none', reason: c.guard };
	if (c.scrambleRefused && !c.inInspection) return { kind: 'none', reason: 'scramble' };
	if (c.now - onset > MAX_ONSET_AGE_MS) return { kind: 'none', reason: 'stale' };

	const start = Math.min(onset, c.now);

	if (c.inInspection) {
		if (c.dnfTime) return { kind: 'none', reason: 'dnf' };
		// The DNF itself waits CAMERA_DNF_GRACE_MS for this event; judge it by the onset too.
		if (c.inspectionStartedAt !== null && start - c.inspectionStartedAt >= c.inspectionDelayMs + 2000) {
			return { kind: 'none', reason: 'dnf' };
		}
		// The inspection interval flips addTwoToSolve on its own 100 ms tick, and this event
		// arrives a few frames after the onset. Judge +2 by the onset, as the magnet does.
		const addTwo = c.inspectionStartedAt !== null && start - c.inspectionStartedAt >= c.inspectionDelayMs;
		return { kind: 'startTimer', onset: start, addTwo };
	}

	if (c.inspectionEnabled) {
		// startInspection would start a blind solve itself, without the backdated onset.
		if (c.exceptBld) return { kind: 'startTimer', onset: start };
		// Inspection is backdated like the solve: it began when the hands left the pads, not
		// when the brain confirmed it.
		return { kind: 'startInspection', onset: start };
	}

	return { kind: 'startTimer', onset: start };
}

/**
 * How far the hands are off their pads, in each pad's hand sizes: the larger of the two, as
 * the pad timer measures it (its `disp`), rebuilt from the trimmed snapshot the brain sends.
 * Two palms are left to right like the pads; a lone palm belongs to the nearer pad. Null with
 * no pads or no palm in view.
 */
export function padDisplacement(pads: PadPoint[] | null, palms: PadPoint[]): number | null {
	if (!pads || pads.length !== 2 || !palms.length) return null;
	const dist = (a: PadPoint, b: PadPoint) => Math.hypot(a.x - b.x, a.y - b.y);
	let worst: number | null = null;
	pads.forEach((pad, s) => {
		let palm: PadPoint | null = null;
		if (palms.length >= 2) palm = palms[s];
		else if (dist(palms[0], pad) <= dist(palms[0], pads[1 - s])) palm = palms[0];
		if (!palm) return;
		const d = dist(palm, pad) / pad.scale;
		worst = worst === null ? d : Math.max(worst, d);
	});
	return worst;
}

/**
 * Share of the start distance (the brain's leaveFar) at which the green goes out. The start
 * itself needs the full distance.
 */
export const EARLY_LEAVE = 0.7;

/** Digits green: armed, no solve running, and no hand has started to leave its pad. */
export function cameraGreen(snap: Pick<BrainSnap, 'state' | 'pads' | 'palms'>, running: boolean, leaveFar: number): boolean {
	if (running || snap.state !== 'ready') return false;
	const d = padDisplacement(snap.pads, snap.palms);
	return d === null || d <= EARLY_LEAVE * leaveFar;
}

/**
 * The camera's stop (or abort) applies only to the solve it timed: one is running (Space may
 * have ended it) and it began at this brain start (`solveStartT`, the capture time of the start
 * that began it). A brain reset mid-solve (the camera reopened) times a later lift instead, and
 * its stop would save the scrambling as the solve.
 */
export function cameraStopApplies(solving: boolean, ev: PadEvent, solveStartT: number | null): boolean {
	return solving && solveStartT !== null && typeof ev.timeMs === 'number' && ev.timeMs > 0 &&
		Math.abs(ev.t - ev.timeMs - solveStartT) < 1;
}

/**
 * The brain is still timing the solve on the timer, the one that began at `solveStartT`, so the
 * hands coming back can stop it. Once this is false for a solve it stays false.
 */
export function cameraHoldsSolve(snap: Pick<BrainSnap, 'state' | 'startT'> | null, solveStartT: number | null): boolean {
	return !!snap && snap.state === 'solving' && solveStartT !== null && snap.startT === solveStartT;
}

/** How long the picture may be gone during a solve before the user is told to stop with Space. */
export const CAMERA_CUT_HINT_MS = 3000;

/**
 * The time the display freezes at while the hands sit in the stop pose (pad timer
 * pendingStopT), in seconds since the solve started; null when it should keep running.
 */
export function frozenSeconds(pendingStopEpoch: number | null, timeStartedAt: number | null): number | null {
	if (pendingStopEpoch === null || timeStartedAt === null) return null;
	const s = (pendingStopEpoch - timeStartedAt) / 1000;
	return s > 0 ? s : null;
}

/** The brain's stop confirmation (pad timer stopMs) when an older brain does not report it. */
export const DEFAULT_STOP_MS = 400;

/**
 * How far the stop confirmation has got, 0..1, while the hands sit in the stop pose of a running
 * solve (the ring drawn around each hand); null otherwise.
 */
export function stopHoldProgress(snap: Pick<BrainSnap, 'state' | 'pendingStopT' | 'stopRunMs'> | null, stopMs: number): number | null {
	if (!snap || snap.state !== 'solving' || snap.pendingStopT === null) return null;
	if (!(stopMs > 0)) return 1;
	return Math.max(0, Math.min(1, snap.stopRunMs / stopMs));
}

/**
 * A solve ended some other way (Space, Escape) while the brain still waited for the hands: the
 * camera missed the stop, and the user is told to hold the hands on the table.
 */
export function cameraMissedStop(brainState: PadState | null | undefined, timerRunning: boolean): boolean {
	return !timerRunning && brainState === 'solving';
}

/** How long the brain has to go on missing a hand before the user is told. */
export const MISSING_HAND_MS = 500;

// ---------- Quality warnings ----------

export type CameraWarning = 'low_fps' | 'dark' | 'low_res' | 'slow' | 'no_hands';

export interface CameraQualityInput {
	/** A phone linked to the timer: its picture size is not the user's to set. */
	phone: boolean;
	/** Frames per second the camera delivers (0 while unknown). */
	cameraFps: number;
	height: number;
	/** Mean luma 0-255 of a small copy of the frame, null while unknown. */
	brightness: number | null;
	/** Average model time per frame in ms (0 while unknown). */
	modelMs: number;
	/** A hand was seen since this picture started. */
	handsSeen: boolean;
	/** Both hands are in the latest result. */
	bothHands: boolean;
	/** Ms since the model became ready. */
	runningMs: number;
}

export const QUALITY = {
	minFps: 20,
	minHeight: 480,
	// Mean luma.
	minBrightness: 40,
	maxModelMs: 50,
	noHandsMs: 6000,
	// Readings settle during the first seconds (auto exposure, model warm-up).
	settleMs: 3000,
	// A problem has to last this long before it is said.
	holdMs: 3000,
	// How far past its limit a reading has to come back before a warning goes.
	clear: 1.15,
};

/** The warning on screen and since when each problem has been there. */
export interface WarningWatch {
	shown: CameraWarning | null;
	since: Partial<Record<CameraWarning, number>>;
}

export const NO_WARNING: WarningWatch = { shown: null, since: {} };

/** What is wrong with the picture, most important first. `ease` moves the limits for a warning already shown. */
function cameraProblems(q: CameraQualityInput, ease: number): CameraWarning[] {
	const out: CameraWarning[] = [];
	const slowPicture = q.cameraFps > 0 && q.cameraFps < QUALITY.minFps * ease;
	// A phone slows its picture down in the dark: more light is the advice that helps.
	if (slowPicture && !q.phone) out.push('low_fps');
	// A dark table with both hands in sight is no problem.
	if (q.brightness !== null && q.brightness < QUALITY.minBrightness * ease && !q.bothHands) out.push('dark');
	if (slowPicture && q.phone) out.push('low_fps');
	if (!q.phone && q.height > 0 && q.height < QUALITY.minHeight) out.push('low_res');
	if (q.modelMs > QUALITY.maxModelMs / ease) out.push('slow');
	if (!q.handsSeen && q.runningMs > QUALITY.noHandsMs) out.push('no_hands');
	return out;
}

/**
 * The next state of the one warning about the camera. A problem is said once it has lasted; the
 * warning on screen stays until its reading is clearly back, and only then can another follow.
 * Darkness alone takes over from hands that are not seen: light is the advice that helps.
 */
export function watchWarnings(prev: WarningWatch, q: CameraQualityInput, now: number): WarningWatch {
	if (q.runningMs < QUALITY.settleMs) return NO_WARNING;
	const since: WarningWatch['since'] = {};
	const problems = cameraProblems(q, 1);
	for (const p of problems) since[p] = prev.since[p] ?? now;
	const lasted = problems.filter((p) => now - since[p] >= QUALITY.holdMs);
	if (prev.shown === 'no_hands' && lasted.includes('dark')) return { shown: 'dark', since };
	if (prev.shown && cameraProblems(q, QUALITY.clear).includes(prev.shown)) return { shown: prev.shown, since };
	return { shown: lasted[0] || null, since };
}

/** Mean luma of RGBA pixel data. Pure. */
export function meanLuma(data: ArrayLike<number>): number | null {
	const n = Math.floor(data.length / 4);
	if (!n) return null;
	let sum = 0;
	for (let i = 0; i < n; i++) {
		sum += 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
	}
	return sum / n;
}
