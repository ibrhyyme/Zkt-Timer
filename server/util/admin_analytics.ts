// Shaping for the admin Analytics page. The SQL returns sparse counts; these pure
// functions turn them into the rows the page draws, so the rules (which cell is not
// over yet, what counts as a device) are pinned in a test, not buried in a resolver.

const DAY_MS = 24 * 60 * 60 * 1000;

/** Weeks after signup the retention table reports. */
export const RETENTION_OFFSETS = [1, 2, 4, 8] as const;
/** Signup weeks shown, the running one included. Oldest + 8 weeks stays inside the 90-day heartbeat window. */
export const RETENTION_WEEKS = 12;

function keyToUtc(key: string): number {
	const [y, m, d] = key.split('-').map(Number);
	return Date.UTC(y, m - 1, d);
}

function utcToKey(ms: number): string {
	return new Date(ms).toISOString().slice(0, 10);
}

/** Monday keys (YYYY-MM-DD) of the last `count` weeks, oldest first, ending with `currentWeek`. */
export function cohortWeekKeys(currentWeek: string, count: number = RETENTION_WEEKS): string[] {
	const end = keyToUtc(currentWeek);
	const keys: string[] = [];
	for (let i = count - 1; i >= 0; i--) keys.push(utcToKey(end - i * 7 * DAY_MS));
	return keys;
}

export interface RetentionCell {
	offset: number;
	/** null while that week has not ended yet: an empty cell, not a zero. */
	active: number | null;
	/** active / cohort size, 0..1; null with `active` or for an empty cohort. */
	rate: number | null;
}

export interface RetentionRow {
	week: string;
	size: number;
	cells: RetentionCell[];
}

/**
 * @param sizes signups per cohort week
 * @param active members of a cohort active in the week `offset` weeks after it
 * @param currentWeek Monday key of the running week: a cell counts only once its week is over
 */
export function buildRetention(
	weeks: string[],
	sizes: {week: string; size: number}[],
	active: {week: string; offset: number; count: number}[],
	currentWeek: string
): RetentionRow[] {
	const sizeOf = new Map(sizes.map((s) => [s.week, s.size]));
	const activeOf = new Map(active.map((a) => [`${a.week}|${a.offset}`, a.count]));
	const current = keyToUtc(currentWeek);

	return weeks.map((week) => {
		const size = sizeOf.get(week) ?? 0;
		const start = keyToUtc(week);
		const cells = RETENTION_OFFSETS.map((offset): RetentionCell => {
			// The activity week starts `offset` weeks after the cohort week and must be over.
			const over = start + offset * 7 * DAY_MS < current;
			if (!over) return {offset, active: null, rate: null};
			const count = activeOf.get(`${week}|${offset}`) ?? 0;
			return {offset, active: count, rate: size > 0 ? count / size : null};
		});
		return {week, size, cells};
	});
}

export const DEVICE_KINDS = ['web', 'android', 'ios', 'multiple', 'unknown'] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

/** One member's device class: the one platform seen, several, or none recorded yet. */
export function deviceKind(lastPlatform: string | null, platformsSeen: string[] | null): DeviceKind {
	const seen = new Set((platformsSeen ?? []).filter(Boolean));
	if (lastPlatform) seen.add(lastPlatform);
	if (seen.size > 1) return 'multiple';
	if (seen.size === 0) return 'unknown';
	const only = [...seen][0];
	return (DEVICE_KINDS as readonly string[]).includes(only) ? (only as DeviceKind) : 'unknown';
}

/** Counts per device class in a fixed order, every class present. */
export function shapeDevices(counts: {kind: string; count: number}[]): {kind: DeviceKind; count: number}[] {
	const byKind = new Map<string, number>();
	for (const c of counts) byKind.set(c.kind, (byKind.get(c.kind) ?? 0) + c.count);
	return DEVICE_KINDS.map((kind) => ({kind, count: byKind.get(kind) ?? 0}));
}
