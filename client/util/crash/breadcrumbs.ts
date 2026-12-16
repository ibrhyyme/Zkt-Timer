import {getApiBase} from '../api-base';

/**
 * The last few things that happened before an error, sent along with its report
 * (report.ts). Kept in memory only; nothing leaves the device until something breaks.
 *
 * Privacy: what the user typed, texts on the page, GraphQL variables and address queries
 * never get in. A pressed button is named by its CSS class, because its label can be a
 * user name, a session name or a message. The server checks the same rules again
 * (sanitizeSteps in server/util/client_crash/stack.ts).
 *
 * This runs under the timer: no timers, passive listeners, work only when something
 * happens, and nothing here may throw into the app.
 */

export type StepType = 'page' | 'press' | 'request' | 'network';

interface Step {
	type: StepType;
	text: string;
	at: number;
	times: number;
}

export interface ReportedStep {
	type: StepType;
	text: string;
	/** Milliseconds between the step (its last repeat) and the error. */
	ms_before: number;
	times: number;
}

export const MAX_STEPS = 15;
const MAX_TEXT = 160;

let steps: Step[] = [];

export function addStep(type: StepType, text: string): void {
	if (!text) return;
	const at = Date.now();
	const last = steps[steps.length - 1];
	// A request that fails every second would push out everything that led up to it.
	if (last && last.type === type && last.text === text) {
		last.times++;
		last.at = at;
		return;
	}
	steps.push({type, text: text.slice(0, MAX_TEXT), at, times: 1});
	if (steps.length > MAX_STEPS) steps.shift();
}

export function stepsBeforeNow(): ReportedStep[] {
	const now = Date.now();
	return steps.map(({type, text, at, times}) => ({type, text, ms_before: Math.max(0, now - at), times}));
}

export function clearSteps(): void {
	steps = [];
}

/** Runs a recorder; whatever goes wrong in it stays in it. */
function quietly(record: () => void): void {
	try {
		record();
	} catch (e) {
		// A missing step is fine, a broken page is not.
	}
}

// ---------------------------------------------------------------- pressed buttons and links

const PRESSABLE =
	'button, a, summary, select, input[type="checkbox"], input[type="radio"], input[type="submit"], input[type="file"], ' +
	'[role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="switch"], [role="radio"], [role="checkbox"]';

// The shared Button and IconButton: their class says nothing about which button it was.
const GENERIC_CLASS = /^zt-(icon-)?button(__|--|$)/;

function ownClasses(el: Element): string[] {
	// getAttribute: className of an SVG element is an object.
	return (el.getAttribute('class') || '').split(/\s+/).filter((name) => name.startsWith('zt-'));
}

function tellingClass(el: Element): string | undefined {
	return ownClasses(el).find((name) => !GENERIC_CLASS.test(name));
}

/**
 * "button zt-solve-info__delete", or for a shared button "button in zt-sessions__actions 2/3":
 * the nearest block that has a name of its own, and which of its children was pressed.
 */
export function describePress(target: EventTarget | null): string | null {
	const el = (target as Element)?.closest?.(PRESSABLE);
	if (!el) return null;
	const tag = el.getAttribute('role') || el.localName;
	const own = tellingClass(el);
	if (own?.includes('__')) return `${tag} ${own}`;

	let child: Element = el;
	let block = el.parentElement;
	while (block && !tellingClass(block)) {
		child = block;
		block = block.parentElement;
	}
	const name = own ? `${tag} ${own}` : tag;
	if (!block) return name;
	const siblings = Array.from(block.children);
	const place = siblings.length > 1 ? ` ${siblings.indexOf(child) + 1}/${siblings.length}` : '';
	return `${name} in ${tellingClass(block)}${place}`;
}

// ---------------------------------------------------------------- failed requests

/** Path on our own server, only the host elsewhere (a third party's path can hold an API key). */
export function describeUrl(input: unknown): string {
	const raw = typeof input === 'string' ? input : (input as Request)?.url || String(input);
	const url = new URL(raw, window.location.href);
	if (url.protocol === 'data:' || url.protocol === 'blob:') return url.protocol;
	const own = url.host === window.location.host || url.host === new URL(getApiBase()).host;
	return own ? url.pathname : url.host;
}

function watchFetch(): void {
	const original = window.fetch;
	if (typeof original !== 'function') return;
	const note = (input: unknown, init: RequestInit | undefined, outcome: string) =>
		quietly(() => {
			const url = describeUrl(input);
			// GraphQL is noted with its field name by graphql_steps.ts; a lost report is not a step.
			if (url === '/graphql' || url === '/api/client-crash') return;
			const method = init?.method || (input as Request)?.method || 'GET';
			addStep('request', `${method.toUpperCase()} ${url} ${outcome}`);
		});
	window.fetch = function fetch(input: RequestInfo | URL, init?: RequestInit) {
		return original.call(window, input, init).then(
			(response: Response) => {
				if (response.status >= 400) note(input, init, String(response.status));
				return response;
			},
			(error: any) => {
				// An abort is the app changing its mind, not a failure.
				if (error?.name !== 'AbortError') note(input, init, error?.name || 'failed');
				throw error;
			}
		);
	};
}

// ---------------------------------------------------------------- page changes

/**
 * Watches the address itself, not the router: an effect on the route would run only after the
 * new page has rendered, and the page that crashes while rendering is the one that matters.
 */
function watchPages(): void {
	let path: string | null = null;
	const note = () =>
		quietly(() => {
			if (window.location.pathname === path) return;
			path = window.location.pathname;
			addStep('page', path);
		});
	for (const method of ['pushState', 'replaceState'] as const) {
		const original = window.history[method];
		window.history[method] = function (...args: Parameters<History['pushState']>) {
			original.apply(window.history, args);
			note();
		};
	}
	window.addEventListener('popstate', note);
	note();
}

/** Called once, with the error handlers (report.ts), before the router exists. */
export function watchSteps(): void {
	quietly(() => {
		watchPages();
		watchFetch();
		// Capture on window: the step is in before the handler it triggers can throw.
		window.addEventListener(
			'click',
			(event) => quietly(() => addStep('press', describePress(event.target) || '')),
			{capture: true, passive: true}
		);
		window.addEventListener('online', () => addStep('network', 'online'));
		window.addEventListener('offline', () => addStep('network', 'offline'));
		if (navigator.onLine === false) addStep('network', 'offline');
	});
}
