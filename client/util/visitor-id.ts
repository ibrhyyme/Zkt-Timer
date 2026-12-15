import {isVisitorId} from '../../shared/visitor_id';

// A random id for this device, kept in localStorage. It carries nothing about the person;
// it only lets the admin dashboard count a device that uses the app without an account
// once a day (visitor-ping.ts) and its open tabs once (the Socket.IO handshake).
const KEY = 'zkt_visitor_id';

let cached: string | null = null;

function newId(): string {
	if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
	const b = crypto.getRandomValues(new Uint8Array(16));
	b[6] = (b[6] & 0x0f) | 0x40;
	b[8] = (b[8] & 0x3f) | 0x80;
	const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** This device's visitor id, created on first use. Null on the server. */
export function getVisitorId(): string | null {
	if (cached) return cached;
	if (typeof window === 'undefined') return null;
	try {
		const stored = localStorage.getItem(KEY);
		if (isVisitorId(stored)) return (cached = stored);
		const id = newId();
		localStorage.setItem(KEY, id);
		return (cached = id);
	} catch {
		return null;
	}
}
