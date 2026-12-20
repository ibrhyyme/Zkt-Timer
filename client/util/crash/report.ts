import {getApiBase} from '../api-base';
import {getSessionToken} from '../auth/session-token';
import {isAndroidNative, isNative} from '../platform';
import {stepsBeforeNow, watchSteps} from './breadcrumbs';

/**
 * Our own client error reporting: POSTs to /api/client-crash on our server, nothing
 * goes to a third party. Same code on the web and in the native WebView (absolute API
 * base + Bearer there). Server side and admin page: see the client-crash skill.
 */

type CrashKind = 'boundary' | 'error' | 'rejection';

// One broken page can throw in a loop; a handful of reports says everything.
const MAX_REPORTS_PER_PAGE = 10;

let sent = 0;
const seen = new Set<string>();
let sessionCounted = false;
let crashCounted = false;

/**
 * The heartbeat's first successful tick counts this page load as a session for the
 * crash-free rate; a crash report sent before that counts it instead. One count either way.
 */
export function takeSessionCount(): boolean {
	if (sessionCounted) return false;
	sessionCounted = true;
	return true;
}

/** Undo for a heartbeat that failed to go out, so the next one carries the count. */
export function releaseSessionCount(): void {
	sessionCounted = false;
}

// Errors we cannot act on: offline fetches, extension code, a cross-origin script
// without detail, ResizeObserver's harmless loop warning. Server filters the same.
const NOISE = /^(Script error\.?|ResizeObserver loop.*|Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?|The network connection was lost\.?)$/i;

/**
 * Not one frame from our scripts, which are all served from /dist/: an in-app browser's injected
 * bridge (`<anonymous>` frames) or a proxy's own script. Same rule as the server's isNoise.
 */
function onlyForeignFrames(stack: string): boolean {
	const frames = stack.split('\n').filter((line) => /:\d+:\d+\)?\s*$/.test(line));
	return frames.length > 0 && frames.every((line) => !/\/dist\/|blob:/.test(line));
}

/** A promise rejected with a DOM event (a script or image that failed) stringifies to {"isTrusted":true}. */
function describeEvent(event: Event): string {
	const target = event.target as any;
	const url = target?.src || target?.href || target?.url;
	return [
		`${event.constructor.name} "${event.type}"`,
		target?.constructor?.name,
		typeof url === 'string' ? url.split('?')[0] : null,
		target?.error ? `${target.error.name}: ${target.error.message}` : null,
	].filter(Boolean).join(' ');
}

/**
 * An object whose fields JSON does not see: an Error made in another frame (instanceof fails
 * on it) or a browser's own error object. A report that said only `{}` named nothing.
 */
function describeOpaque(error: any): {message: string; stack: string} {
	const type = error.name || error.constructor?.name || 'Object';
	const detail = error.message || (error.code !== undefined ? `code ${error.code}` : '{}');
	return {message: `${type}: ${detail}`.slice(0, 500), stack: typeof error.stack === 'string' ? error.stack : ''};
}

export function describe(error: unknown): {message: string; stack: string} {
	if (error instanceof Error) {
		return {message: `${error.name}: ${error.message}`, stack: error.stack || ''};
	}
	if (typeof error === 'string') return {message: error, stack: ''};
	if (typeof Event !== 'undefined' && error instanceof Event) return {message: describeEvent(error).slice(0, 500), stack: ''};
	try {
		const json = JSON.stringify(error);
		if (json === '{}') return describeOpaque(error as any);
		return {message: json?.slice(0, 500) || String(error), stack: ''};
	} catch (e) {
		return {message: String(error), stack: ''};
	}
}

export function reportClientError(kind: CrashKind, error: unknown, componentStack?: string | null): void {
	if (typeof window === 'undefined') return;
	try {
		const {message, stack} = describe(error);
		// Not only `instanceof Error`: one made in another frame carries the same message.
		const bare = typeof (error as any)?.message === 'string' ? (error as any).message : message;
		if (NOISE.test(bare.trim()) || /-extension:\/\//.test(stack.split('\n').slice(0, 3).join('\n')) || onlyForeignFrames(stack)) return;

		const key = `${message}|${stack.split('\n')[1] || ''}`;
		if (seen.has(key) || sent >= MAX_REPORTS_PER_PAGE) return;
		seen.add(key);
		sent++;

		const fatal = kind === 'boundary';
		const countCrash = fatal && !crashCounted;
		if (countCrash) crashCounted = true;

		const body = JSON.stringify({
			kind,
			message,
			stack,
			component_stack: componentStack || null,
			path: window.location.pathname,
			release: process.env.RELEASE_NAME,
			platform: isNative() ? (isAndroidNative() ? 'android' : 'ios') : 'web',
			count_session: takeSessionCount(),
			count_crash: countCrash,
			steps: stepsBeforeNow(),
		});
		void send(body);
	} catch (e) {
		// Reporting must never add a second failure.
	}
}

async function send(body: string): Promise<void> {
	try {
		const headers: Record<string, string> = {'Content-Type': 'application/json'};
		if (isNative()) {
			headers['X-ZKT-Native'] = '1';
			const token = await getSessionToken();
			if (token) headers.Authorization = `Bearer ${token}`;
		}
		await fetch(`${getApiBase()}/api/client-crash`, {
			method: 'POST',
			headers,
			body,
			credentials: isNative() ? 'include' : 'same-origin',
			// The page may be reloaded right after a crash; let the request finish.
			keepalive: true,
		});
	} catch (e) {
		// Offline or blocked: the report is lost, nothing else to do.
	}
}

let installed = false;

/** Errors outside React rendering: event handlers, timers, promises nobody awaited. */
export function installGlobalErrorHandlers(): void {
	if (installed || typeof window === 'undefined') return;
	installed = true;
	watchSteps();
	window.addEventListener('error', (event: ErrorEvent) => {
		reportClientError('error', event.error ?? event.message);
	});
	window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
		reportClientError('rejection', event.reason);
	});
}
