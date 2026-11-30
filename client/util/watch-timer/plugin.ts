import { Capacitor, registerPlugin, PluginListenerHandle } from '@capacitor/core';
import { isNative } from '../platform';
import { setWatchTimerStatus } from './status_store';
import type { WatchLinkStatus, WatchSolve, WatchStartEvent, WatchStateEvent, WatchSessionEvent } from './types';

interface WatchTimerNativePlugin {
	getStatus(): Promise<WatchLinkStatus>;
	command(options: { name: 'start' | 'stop' | 'status'; pro?: boolean; lang?: string }): Promise<Partial<WatchSessionEvent>>;
	setContext(options: { pro: boolean; lang: string; readyHold: number }): Promise<void>;
	takeSolves(): Promise<{ solves: WatchSolve[] }>;
	ackSolves(options: { ids: string[] }): Promise<void>;
	setBle(options: { on: boolean }): Promise<void>;
	jsLog(options: { line: string }): Promise<void>;
	resetScramble(): Promise<void>;
	addListener(eventName: 'status', listener: (status: WatchLinkStatus) => void): Promise<PluginListenerHandle>;
	addListener(eventName: 'state', listener: (event: WatchStateEvent) => void): Promise<PluginListenerHandle>;
	addListener(eventName: 'start', listener: (event: WatchStartEvent) => void): Promise<PluginListenerHandle>;
	addListener(eventName: 'session', listener: (event: WatchSessionEvent) => void): Promise<PluginListenerHandle>;
	addListener(eventName: 'solve', listener: (solve: WatchSolve) => void): Promise<PluginListenerHandle>;
}

// Behind the native guard so the handle is null on web and during SSR.
const WatchTimer = isNative() ? registerPlugin<WatchTimerNativePlugin>('WatchTimer') : null;

const PROBE_TIMEOUT_MS = 1500;

/** Apple Watch exists only next to an iPhone. */
export function isWatchTimerPlatform(): boolean {
	return isNative() && Capacitor.getPlatform() === 'ios';
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
	return Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

export interface WatchTimerHandlers {
	status?: (status: WatchLinkStatus) => void;
	state?: (event: WatchStateEvent) => void;
	start?: (event: WatchStartEvent) => void;
	session?: (event: WatchSessionEvent) => void;
	solve?: (solve: WatchSolve) => void;
}

let handlers: WatchTimerHandlers = {};

/**
 * Off in release. On (with the native traceOn switches) for a USB trace session: a line into the
 * iPhone's system log next to the watch's own trace. The web side's decisions are otherwise
 * invisible there.
 */
const WATCH_JS_TRACE = false;

export function watchTrace(line: string): void {
	if (!WATCH_JS_TRACE || !WatchTimer) return;
	WatchTimer.jsLog({ line }).catch(() => {});
}

/** The service owns the one set of native listeners. */
export function setWatchTimerHandlers(next: WatchTimerHandlers): void {
	handlers = next;
}

let probePromise: Promise<WatchLinkStatus | null> | null = null;

/**
 * Once per session. Every App Store binary without the plugin (the plugin only ships in the
 * private release build) rejects, or on Capacitor's iOS bridge may never settle, hence the
 * timeout. Attaches the native listeners, which are never removed.
 */
export function probeWatchTimer(): Promise<WatchLinkStatus | null> {
	if (!WatchTimer || !isWatchTimerPlatform()) return Promise.resolve(null);
	if (!probePromise) {
		probePromise = (async () => {
			try {
				const status = await withTimeout(WatchTimer.getStatus(), PROBE_TIMEOUT_MS);
				if (!status || !status.supported) return null;
				const attached = await withTimeout(
					Promise.all([
						// The store follows the watch whether or not the timer is on screen.
						WatchTimer.addListener('status', (s) => {
							setWatchTimerStatus({ link: s });
							handlers.status?.(s);
						}),
						WatchTimer.addListener('state', (e) => {
							// The watch sends states only while its session runs. Its "session on" can be
							// lost (sent before Bluetooth linked, WatchConnectivity refused: test
							// 2026-11-30, the phone then never turned green), so a state says it too.
							setWatchTimerStatus({ detector: e.s, sessionOn: true });
							handlers.state?.(e);
						}),
						WatchTimer.addListener('start', (e) => handlers.start?.(e)),
						WatchTimer.addListener('session', (e) => {
							setWatchTimerStatus({ sessionOn: !!e.on, sessionBy: e.by ?? null, ...(e.s ? { detector: e.s } : {}) });
							handlers.session?.(e);
						}),
						WatchTimer.addListener('solve', (s) => handlers.solve?.(s)),
					]),
					PROBE_TIMEOUT_MS
				);
				if (!attached) return null;
				setWatchTimerStatus({ link: status });
				return status;
			} catch (e) {
				// A binary without the plugin. Expected, not an error worth logging.
				return null;
			}
		})().then((result) => {
			probeResult = result;
			return result;
		});
	}
	return probePromise;
}

let probeResult: WatchLinkStatus | null | undefined;

/** undefined until the probe settles (or before it was ever asked), then its result. */
export function peekWatchTimerProbe(): WatchLinkStatus | null | undefined {
	return probeResult;
}

export async function watchCommand(name: 'start' | 'stop' | 'status', pro: boolean, lang: string): Promise<Partial<WatchSessionEvent> | null> {
	if (!WatchTimer) return null;
	try {
		return await WatchTimer.command({ name, pro, lang });
	} catch (e) {
		// Watch app not in front: the status listener says when it is.
		return null;
	}
}

let sentContext: string | null = null;

/**
 * Pro, the app language and the ready hold for the watch. Several hooks ask; only a change is
 * sent. The context replaces the previous one whole, so every field goes every time.
 */
export async function setWatchContext(pro: boolean, lang: string, readyHold: number): Promise<void> {
	if (!WatchTimer) return;
	const key = `${pro}:${lang}:${readyHold}`;
	if (key === sentContext) return;
	sentContext = key;
	try {
		await WatchTimer.setContext({ pro, lang, readyHold });
	} catch (e) {
		// Not activated yet: let the next call send it again.
		sentContext = null;
	}
}

/**
 * The phone advertises a Bluetooth service the watch writes its events to: WatchConnectivity
 * refuses live messages while the watch screen is dimmed, so without it the phone missed the stop.
 */
export async function setWatchBle(on: boolean): Promise<void> {
	if (!WatchTimer) return;
	try {
		await WatchTimer.setBle({ on });
	} catch (e) {
		// A build without the Bluetooth link: the WatchConnectivity path still works.
	}
}

/** The phone was touched while no solve runs: the movement the watch saw was the phone, not a scramble. */
export async function watchResetScramble(): Promise<void> {
	if (!WatchTimer) return;
	try {
		await WatchTimer.resetScramble();
	} catch (e) {
		// A build without the method: the watch keeps its own reading.
	}
}

export async function takeWatchSolves(): Promise<WatchSolve[]> {
	if (!WatchTimer) return [];
	try {
		const { solves } = await WatchTimer.takeSolves();
		return Array.isArray(solves) ? solves : [];
	} catch (e) {
		return [];
	}
}

export async function ackWatchSolves(ids: string[]): Promise<void> {
	if (!WatchTimer || !ids.length) return;
	try {
		await WatchTimer.ackSolves({ ids });
	} catch (e) {
		// Kept natively and offered again next time; the native side drops a repeated id.
	}
}
