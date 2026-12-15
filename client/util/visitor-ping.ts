import {getApiBase} from './api-base';
import {getSessionToken} from './auth/session-token';
import {isNative} from './platform';
import {getVisitorId} from './visitor-id';

// Once a day this device tells the server "used the app today" (POST /api/visit), signed
// in or not, so the admin dashboard can count everyone who uses the app, accounts or not.
// It waits for a real touch, click or key, so a page nobody uses (a crawler, a tab left
// in the background) is not counted. No timer: the check rides on those events, at most
// once a minute, and sends only when the Istanbul day or the account changed.

const SENT_KEY = 'zkt_visit_sent';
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

async function ping(): Promise<void> {
	const visitorId = getVisitorId();
	if (!visitorId) return;
	const mark = `${dayFormat.format(new Date())}|${accountId ?? ''}`;
	try {
		if (localStorage.getItem(SENT_KEY) === mark) return;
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
			body: JSON.stringify({visitorId}),
			credentials: isNative() ? 'include' : 'same-origin',
		});
		// Not marked on failure: the next engagement after RECHECK_MS tries again.
		if (res.ok) localStorage.setItem(SENT_KEY, mark);
	} catch {
		// Offline: same, the next engagement retries.
	} finally {
		inFlight = false;
	}
}

function onEngage(): void {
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
}

/** The signed-in account, or null. A change sends the visit again on the next engagement. */
export function setVisitorAccount(id: string | null): void {
	if (id === accountId) return;
	accountId = id;
	nextCheckAt = 0;
}
