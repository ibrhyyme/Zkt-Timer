/**
 * Device-scoped restore for Basic members (owner decision 2026-12-17).
 *
 * Every solve is tagged with the device it was made on (Solve.device_id). Reading the whole
 * history on every device is Pro; a Basic device restoring from the server gets its own solves
 * plus every untagged one. Untagged solves (made before tagging, or by an older app) are never
 * hidden from any device: hiding them would take away history people already had.
 *
 * The device id is the client's word (client/util/device-id.ts). Accepted as a risk: the other
 * Pro limits trust the client the same way.
 */

/** A Basic member may move the other devices' solves onto one device this often. */
export const DEVICE_MOVE_INTERVAL_DAYS = 30;

const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * The device id as it may be stored, or null. Never throws: a missing or malformed id must
 * not cost a solve its save, it only leaves the solve untagged (visible on every device).
 */
export function cleanDeviceId(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	return DEVICE_ID_PATTERN.test(value) ? value : null;
}

/**
 * Whether restore reads are limited to one device for this account. With Pro switched off
 * globally, or for a Pro member, every device gets everything.
 */
export function restoreIsDeviceScoped(proEnabled: boolean, userIsPro: boolean): boolean {
	return proEnabled && !userIsPro;
}

/**
 * The solve filter for a device-scoped restore: this device's solves and the untagged ones.
 * Without a usable device id (an older app that does not send one) only the untagged ones,
 * which is everything such an app has ever written.
 */
export function deviceScopeWhere(deviceId: string | null): Record<string, unknown> {
	if (!deviceId) return { device_id: null };
	return { OR: [{ device_id: deviceId }, { device_id: null }] };
}

/** When the next move is allowed after one made at `lastMoveAt`, or null if it is allowed now. */
export function nextDeviceMoveAt(lastMoveAt: Date | null | undefined, now: Date = new Date()): Date | null {
	if (!lastMoveAt) return null;
	const next = new Date(lastMoveAt.getTime() + DEVICE_MOVE_INTERVAL_DAYS * 24 * 60 * 60 * 1000);
	return next > now ? next : null;
}
