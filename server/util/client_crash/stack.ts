import crypto from 'crypto';

/**
 * Pure helpers for client crash reports: payload sanitising, stack parsing, grouping
 * fingerprint and a small user-agent reader. No I/O here, so all of it is unit tested
 * (server/util/client_crash/__tests__/stack.test.ts).
 */

export const CRASH_KINDS = ['boundary', 'error', 'rejection'] as const;
export type CrashKind = (typeof CRASH_KINDS)[number];

export const CRASH_PLATFORMS = ['web', 'ios', 'android'] as const;

const MAX_MESSAGE = 1000;
const MAX_STACK = 16000;
const MAX_COMPONENT_STACK = 8000;
const MAX_PATH = 300;
const MAX_RELEASE = 80;
const MAX_STEPS = 15;
const MAX_STEP_TEXT = 160;
const DAY_MS = 24 * 3600 * 1000;

/** One thing that happened before the error (client/util/crash/breadcrumbs.ts). */
export interface CrashStep {
	type: string;
	text: string;
	ms_before: number;
	times: number;
}

export interface CrashReport {
	kind: CrashKind;
	message: string;
	stack: string;
	componentStack: string | null;
	path: string | null;
	release: string | null;
	platform: string;
	/** Oldest first; null from a client that does not send them (an older build). */
	steps: CrashStep[] | null;
	/** The client has not counted this session yet (no heartbeat went out before the crash). */
	countSession: boolean;
	/** First fatal report of the session: counts one crashed session. */
	countCrash: boolean;
}

function str(value: unknown, max: number): string {
	return typeof value === 'string' ? value.slice(0, max) : '';
}

// What each kind of step may look like. A page text, a typed value or a message does not fit
// any of these, so it is dropped even if a client sends it by mistake.
const STEP_SHAPES = new Map<unknown, RegExp>([
	['page', /^\/\S*$/],
	['press', /^[a-z][\w-]*( zt-[\w-]+)?( in zt-[\w-]+( \d+\/\d+)?)?$/],
	['request', /^(query|mutation|subscription|[A-Z]+) \S+( [\w-]+){1,2}$/],
	['network', /^(online|offline)$/],
]);

function count(value: unknown, min: number, max: number): number {
	const n = Math.round(Number(value));
	return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : min;
}

export function sanitizeSteps(value: unknown): CrashStep[] | null {
	if (!Array.isArray(value)) return null;
	const steps: CrashStep[] = [];
	for (const raw of value.slice(-MAX_STEPS)) {
		// The client cuts queries too; here it also covers a fragment and an older bundle.
		const text = str(raw?.text, MAX_STEP_TEXT).replace(/[?#]\S*/g, '');
		if (!STEP_SHAPES.get(raw?.type)?.test(text)) continue;
		steps.push({type: raw.type, text, ms_before: count(raw.ms_before, 0, DAY_MS), times: count(raw.times, 1, 9999)});
	}
	return steps;
}

/** Validates and trims a request body. Null means the report is not worth storing. */
export function sanitizeCrashReport(body: any): CrashReport | null {
	if (!body || typeof body !== 'object') return null;
	const kind = CRASH_KINDS.includes(body.kind) ? (body.kind as CrashKind) : null;
	if (!kind) return null;

	const message = str(body.message, MAX_MESSAGE).trim();
	const stack = str(body.stack, MAX_STACK);
	if (!message && !stack) return null;
	if (isNoise(message, stack)) return null;

	return {
		kind,
		message: message || '(no message)',
		stack,
		componentStack: str(body.component_stack, MAX_COMPONENT_STACK) || null,
		// Path only: a query string can carry tokens (OAuth callbacks, share links).
		path: str(body.path, MAX_PATH).split('?')[0] || null,
		release: str(body.release, MAX_RELEASE) || null,
		platform: CRASH_PLATFORMS.includes(body.platform) ? body.platform : 'web',
		steps: sanitizeSteps(body.steps),
		countSession: body.count_session === true,
		countCrash: kind === 'boundary' && body.count_crash === true,
	};
}

/**
 * Errors we cannot act on. Browser extensions inject code into the page; a cross-origin
 * script error carries no detail; ResizeObserver's loop warning is harmless. The client
 * filters the same set, this is the server-side backstop for old bundles.
 */
export function isNoise(message: string, stack: string): boolean {
	if (/^Script error\.?$/i.test(message) && !stack) return true;
	if (/ResizeObserver loop/i.test(message)) return true;
	const frames = parseStack(stack);
	if (frames[0] && /-extension:\/\//.test(frames[0].file)) return true;
	// Not one frame from our scripts, which are all served from /dist/: an in-app browser's
	// injected bridge (`<anonymous>` frames: Zalo's zaloJSV2, WebViewJavascriptBridge) or a
	// proxy's own script.
	if (frames.length && frames.every((f) => !/\/dist\/|^blob:/.test(f.file))) return true;
	return false;
}

export interface StackFrame {
	fn: string | null;
	file: string;
	line: number;
	column: number;
}

// Chrome / Edge / Android WebView: "    at fn (url:1:2)", "    at url:1:2", "    at async fn (url:1:2)"
const V8_FRAME = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/;
// Firefox / Safari / WKWebView: "fn@url:1:2", "@url:1:2"
const GECKO_FRAME = /^\s*(?:(.*?)@)?(.+?):(\d+):(\d+)\s*$/;

export function parseStack(stack: string): StackFrame[] {
	const frames: StackFrame[] = [];
	if (!stack) return frames;
	for (const raw of stack.split('\n')) {
		const line = raw.trimEnd();
		const m = line.match(V8_FRAME) || (line.includes('@') || /^\s*\w+:\/\//.test(line) ? line.match(GECKO_FRAME) : null);
		if (!m) continue;
		const fn = m[1] ? m[1].replace(/^async /, '').trim() || null : null;
		frames.push({fn, file: m[2], line: Number(m[3]), column: Number(m[4])});
	}
	return frames;
}

/** A resolved frame: where it sits in our sources. */
export interface ResolvedFrame {
	fn: string | null;
	source: string;
	line: number;
	column: number;
	/** Identifier at the position, from the map's names (stable across unrelated edits). */
	name: string | null;
}

export function formatFrame(frame: StackFrame | ResolvedFrame): string {
	const file = 'source' in frame ? frame.source : frame.file;
	// A resolved frame shows only the map's name: its raw function name is the minified one.
	const fn = 'source' in frame ? frame.name : frame.fn;
	const where = `${file}:${frame.line}:${frame.column}`;
	return fn ? `at ${fn} (${where})` : `at ${where}`;
}

/** URL down to its file name, without the origin or the cache-busting query. */
export function fileBaseName(url: string): string {
	return url.split('?')[0].split('#')[0].split('/').pop() || url;
}

/**
 * The frame that names the group. Resolved: the first frame in our own sources
 * (not node_modules, not the step recorder that wraps fetch and pushState), keyed by file and identifier, without the line, so the same bug
 * keeps its group across deploys that move it. Unresolved: the first frame's file
 * name and function, which is only stable within one build.
 */
export function topFrameKey(resolved: Array<ResolvedFrame | null>, raw: StackFrame[]): string | null {
	const own = resolved.find((f) => f && !/node_modules\/|util\/crash\/breadcrumbs/.test(f.source));
	const pick = own || resolved.find((f) => f);
	if (pick) return pick.name ? `${pick.source}:${pick.name}` : pick.source;
	const first = raw[0];
	if (!first) return null;
	return first.fn ? `${fileBaseName(first.file)}:${first.fn}` : fileBaseName(first.file);
}

/**
 * Message as used for grouping: React's production error links lose their argument
 * list (the error number stays), ids and long numbers collapse, so "item 48213 not
 * found" and "item 99104 not found" land in one group.
 */
export function normalizeMessage(message: string): string {
	return message
		.replace(/\?args\[\]=[^\s]*/g, '')
		// The server's masked error carries a fresh trace id each time (graphql_format_error.ts).
		.replace(/(Hata kodu: )[0-9a-f]{12}/g, '$1<trace>')
		.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
		.replace(/\d{5,}/g, '<n>')
		.trim()
		.slice(0, 300);
}

export function crashFingerprint(message: string, topKey: string | null): string {
	return crypto
		.createHash('sha256')
		.update(`${normalizeMessage(message)}|${topKey || ''}`)
		.digest('hex')
		.slice(0, 40);
}

/** "Chrome 103" / "macOS 10.12": coarse labels for the distribution counters. */
export function describeUserAgent(ua: string): {browser: string; os: string} {
	const u = ua || '';
	let browser = 'Other';
	let m: RegExpMatchArray | null;
	if ((m = u.match(/Edg(?:A|iOS)?\/(\d+)/))) browser = `Edge ${m[1]}`;
	else if ((m = u.match(/OPR\/(\d+)/))) browser = `Opera ${m[1]}`;
	else if ((m = u.match(/SamsungBrowser\/(\d+)/))) browser = `Samsung Internet ${m[1]}`;
	else if ((m = u.match(/(?:Firefox|FxiOS)\/(\d+)/))) browser = `Firefox ${m[1]}`;
	else if ((m = u.match(/CriOS\/(\d+)/))) browser = `Chrome iOS ${m[1]}`;
	else if (/; wv\)/.test(u) && (m = u.match(/Chrome\/(\d+)/))) browser = `Android WebView ${m[1]}`;
	else if ((m = u.match(/Chrome\/(\d+)/))) browser = `Chrome ${m[1]}`;
	else if ((m = u.match(/Version\/(\d+)(?:\.\d+)?.*Safari\//))) browser = `Safari ${m[1]}`;
	else if (/iPhone|iPad|iPod/.test(u)) browser = 'iOS WebView';

	let os = 'Other';
	if ((m = u.match(/(?:iPhone|CPU) OS (\d+)_(\d+)/))) os = `iOS ${m[1]}.${m[2]}`;
	else if ((m = u.match(/Android (\d+(?:\.\d+)?)/))) os = `Android ${m[1]}`;
	else if ((m = u.match(/Mac OS X (\d+)[_.](\d+)/))) os = `macOS ${m[1]}.${m[2]}`;
	else if ((m = u.match(/Windows NT (\d+\.\d+)/))) os = m[1] === '10.0' ? 'Windows 10/11' : `Windows NT ${m[1]}`;
	else if (/CrOS/.test(u)) os = 'ChromeOS';
	else if (/Linux/.test(u)) os = 'Linux';

	return {browser, os};
}
