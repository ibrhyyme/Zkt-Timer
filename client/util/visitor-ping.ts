import {getApiBase} from './api-base';
import {getSessionToken} from './auth/session-token';
import {isNative} from './platform';
import {getVisitorId} from './visitor-id';
import {getAnonSolveCount} from './anon-mode';
import {addEventListener} from './event_handler';
import {
	VisitorUsage,
	emptyVisitorUsage,
	isEmptyUsage,
	isSignupPath,
	mergeUsage,
	parseVisitorUsage,
	withPage,
} from '../../shared/visitor_usage';

// Once a day this device tells the server "used the app today" (POST /api/visit), signed
// in or not, so the admin dashboard can count everyone who uses the app, accounts or not.
// It waits for a real touch, click or key, so a page nobody uses (a crawler, a tab left
// in the background) is not counted. No timer: the check rides on those events, at most
// once a minute, and sends only when the Istanbul day or the account changed.
//
// Without an account the day's usage goes along too (shared/visitor_usage.ts): solves timed,
// page groups opened, whether the sign-up screen was. It is added up on the device and sent
// when the page is hidden or left, and only if it changed since the last send.

const SENT_KEY = 'zkt_visit_sent';
// {day, solves, pages, signup}: today's usage without an account, and the copy last sent.
const USAGE_KEY = 'zkt_visit_usage';
const USAGE_SENT_KEY = 'zkt_visit_usage_sent';
const RECHECK_MS = 60_000;
const ENGAGE_EVENTS = ['pointerdown', 'touchstart', 'keydown', 'wheel'] as const;

// The server files the visit under the Istanbul day; the client keys its "sent" mark the same.
const dayFormat = new Intl.DateTimeFormat('en-CA', {
	timeZone: 'Europe/Istanbul',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
});

let started = false;
let accountId: string | null = null;
let nextCheckAt = 0;
let inFlight = false;
// A real touch, click or key happened on this page load (see onEngage).
let engaged = false;
// Pages opened on this load that are not known yet to be a visitor's: in the app `me` arrives
// after the first page, so they wait here until the page is hidden or a visitor solve is saved.
let pending: VisitorUsage = emptyVisitorUsage();
let anonSolves = 0;

function today(): string {
	return dayFormat.format(new Date());
}

/** The usage stored for today; a previous day's is dropped, the server files by its own day. */
function readUsage(): VisitorUsage {
	try {
		const raw = JSON.parse(localStorage.getItem(USAGE_KEY) || 'null');
		return raw?.day === today() ? parseVisitorUsage(raw) : emptyVisitorUsage();
	} catch {
		return emptyVisitorUsage();
	}
}

function commit(extra: VisitorUsage): void {
	if (isEmptyUsage(extra)) return;
	try {
		localStorage.setItem(USAGE_KEY, JSON.stringify({day: today(), ...mergeUsage(readUsage(), extra)}));
	} catch {
		// Storage refused: this device is not counted either.
	}
}

function commitPending(): void {
	commit(pending);
	pending = emptyVisitorUsage();
}

/** Today's usage if the server does not have it yet, with the mark to leave once it does. */
function unsentUsage(): {usage: VisitorUsage; mark: string} | null {
	const usage = readUsage();
	if (isEmptyUsage(usage)) return null;
	const mark = JSON.stringify({day: today(), ...usage});
	try {
		return localStorage.getItem(USAGE_SENT_KEY) === mark ? null : {usage, mark};
	} catch {
		return null;
	}
}

async function ping(leaving = false): Promise<void> {
	const visitorId = getVisitorId();
	if (!visitorId) return;
	const mark = `${today()}|${accountId ?? ''}`;
	const unsent = leaving ? unsentUsage() : null;
	try {
		if (!unsent && localStorage.getItem(SENT_KEY) === mark) return;
	} catch {
		return;
	}

	inFlight = true;
	try {
		const headers: Record<string, string> = {'Content-Type': 'application/json'};
		if (isNative()) {
			headers['X-ZKT-Native'] = '1';
			const token = await getSessionToken();
			if (token) headers.Authorization = `Bearer ${token}`;
		}
		const res = await fetch(`${getApiBase()}/api/visit`, {
			method: 'POST',
			headers,
			body: JSON.stringify(unsent ? {visitorId, usage: unsent.usage} : {visitorId}),
			credentials: isNative() ? 'include' : 'same-origin',
			// Lets the request outlive a page that is being closed.
			keepalive: leaving,
		});
		// Not marked on failure: the next engagement after RECHECK_MS tries again. A page gone
		// before the answer sends the same totals once more, which the server does not add up.
		if (res.ok) {
			localStorage.setItem(SENT_KEY, mark);
			if (unsent) localStorage.setItem(USAGE_SENT_KEY, unsent.mark);
		}
	} catch {
		// Offline: same, the next engagement retries.
	} finally {
		inFlight = false;
	}
}

function onLeave(): void {
	if (!accountId) commitPending();
	// Same rule as the daily ping: a page nobody touched is not a visit.
	if (!engaged || inFlight) return;
	if (unsentUsage()) void ping(true);
}

function onSolvesChanged(): void {
	const before = anonSolves;
	anonSolves = getAnonSolveCount();
	// One more solve is a timed one; a jump is an import, a drop is a deletion.
	if (accountId || anonSolves !== before + 1) return;
	commitPending();
	commit({...emptyVisitorUsage(), solves: 1});
}

function onEngage(): void {
	engaged = true;
	const now = Date.now();
	if (inFlight || now < nextCheckAt) return;
	nextCheckAt = now + RECHECK_MS;
	void ping();
}

export function startVisitorPing(): void {
	if (started || typeof window === 'undefined') return;
	started = true;
	for (const ev of ENGAGE_EVENTS) {
		// Capture: a component that stops propagation (the timer's keys) still counts.
		document.addEventListener(ev, onEngage, {passive: true, capture: true});
	}
	anonSolves = getAnonSolveCount();
	addEventListener('solveDbUpdatedEvent', onSolvesChanged);
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') onLeave();
	});
	// A full-page navigation (Google or Apple sign-up) in browsers that skip the event above.
	window.addEventListener('pagehide', onLeave);
}

/** A page was opened. Counted only for a visitor without an account. */
export function trackVisitorPage(pathname: string): void {
	if (accountId) return;
	pending = withPage(pending, pathname);
	// Nobody signed in stands on the sign-up screen, and signing up ends this page load.
	if (isSignupPath(pathname)) commitPending();
}

/** The signed-in account, or null. A change sends the visit again on the next engagement. */
export function setVisitorAccount(id: string | null): void {
	if (id === accountId) return;
	accountId = id;
	nextCheckAt = 0;
	// The pages so far were a member's, opened before the account was known.
	if (id) pending = emptyVisitorUsage();
}
