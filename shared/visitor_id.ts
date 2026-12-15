// A random per-device id for counting visitors without an account (admin dashboard).
// The client keeps it in localStorage; the server only accepts this exact shape, so a
// request cannot fill the table with arbitrary text.

const VISITOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isVisitorId(value: unknown): value is string {
	return typeof value === 'string' && VISITOR_ID.test(value);
}
