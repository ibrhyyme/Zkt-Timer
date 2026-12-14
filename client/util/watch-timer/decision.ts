import type { WatchDetectorState, WatchLinkStatus, WatchSolve } from './types';

/**
 * Pure rules of the phone side. The watch decides start and stop; the phone only shows what
 * the watch says and files the solves it sends.
 */

/** A watch solve whose start is this close to the phone's running start is that solve. */
export const SAME_SOLVE_MS = 3000;
/** After the watch drops back to "scramble" with no solve, the phone's running clock is dropped. */
export const ABORT_GRACE_MS = 1500;

export type WatchGuide =
	| 'not_paired'
	| 'install'
	| 'open_app'
	| 'connecting'
	| 'away'
	| 'scramble'
	| 'armed'
	| 'ready'
	| null;

export interface GuideInput {
	link: WatchLinkStatus | null;
	/** The last session state the watch reported. */
	sessionOn: boolean;
	detector: WatchDetectorState;
}

/**
 * The watch's live events reach the phone. WatchConnectivity's reachable alone is false whenever
 * the watch screen is dimmed, while Bluetooth still delivers (test 2026-11-30: ready arrived, the
 * dimmed screen flipped reachable off, and the phone never turned green).
 */
export function watchLinkLive(link: WatchLinkStatus | null): boolean {
	return !!link && (!!link.reachable || !!link.ble);
}

/** The one line under the digits. null while a solve runs: the digits say it all. */
export function watchGuide(i: GuideInput): WatchGuide {
	if (!i.link) return null;
	if (!i.link.paired) return 'not_paired';
	if (!i.link.installed) return 'install';
	if (!watchLinkLive(i.link)) return i.sessionOn ? 'away' : 'open_app';
	if (!i.sessionOn) return 'connecting';
	switch (i.detector) {
		case 'waitingScramble':
			return 'scramble';
		case 'armed':
			return 'armed';
		case 'ready':
			return 'ready';
		default:
			return null;
	}
}

/**
 * What to do with a solve from the watch: end the phone's running clock with the watch's time
 * ('stop'), drop it because a tap on the phone already ended and saved that solve ('drop'), or
 * file it as a solve the phone did not see live ('save').
 */
export function routeWatchSolve(
	solve: WatchSolve,
	phoneStartedAt: number | null,
	phoneStoppedStart: number | null = null
): 'stop' | 'drop' | 'save' {
	if (phoneStartedAt !== null && Math.abs(solve.at - phoneStartedAt) < SAME_SOLVE_MS) return 'stop';
	if (phoneStoppedStart !== null && Math.abs(solve.at - phoneStoppedStart) < SAME_SOLVE_MS) return 'drop';
	return 'save';
}

/** A solve is kept only with a sane time and start. */
export function validWatchSolve(solve: Partial<WatchSolve> | null | undefined): solve is WatchSolve {
	return (
		!!solve &&
		typeof solve.id === 'string' &&
		solve.id.length > 0 &&
		typeof solve.ms === 'number' &&
		Number.isFinite(solve.ms) &&
		solve.ms > 0 &&
		solve.ms < 600_000 &&
		typeof solve.at === 'number' &&
		Number.isFinite(solve.at) &&
		solve.at > 0
	);
}

/** The phone's start for a watch start event: backdated by the watch's own age of the lift. */
export function phoneStartFor(ageMs: unknown, now: number): number {
	const age = typeof ageMs === 'number' && Number.isFinite(ageMs) ? Math.min(Math.max(ageMs, 0), 2000) : 0;
	return now - age;
}

/** The watch speaks five languages; an app language it lacks gets English, the app's fallback. */
const WATCH_LANGUAGES = ['tr', 'en', 'es', 'ru', 'zh'];
export function watchLanguage(i18nLanguage: string | undefined): string {
	const code = (i18nLanguage || '').toLowerCase().split(/[-_]/)[0];
	if (WATCH_LANGUAGES.includes(code)) return code;
	return code ? 'en' : 'tr';
}

export const READY_HOLD_MIN = 1;
export const READY_HOLD_MAX = 3;
export const READY_HOLD_DEFAULT = 1.5;

/**
 * Seconds a resting hand waits for ready, from the stored setting: inside 1.0-3.0 on a 0.1 step
 * (the watch clamps the same way). 1.5 when unset or broken, the watch's tested default.
 */
export function watchReadyHold(stored: unknown): number {
	const n = typeof stored === 'number' ? stored : Number(stored);
	if (stored == null || !Number.isFinite(n)) return READY_HOLD_DEFAULT;
	return Math.round(Math.min(READY_HOLD_MAX, Math.max(READY_HOLD_MIN, n)) * 10) / 10;
}
