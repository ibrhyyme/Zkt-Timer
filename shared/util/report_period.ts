// Calendar periods of the admin activity report, as Istanbul day keys (YYYY-MM-DD).
// Pure day arithmetic: a key names a calendar day, so UTC dates stand in for it and
// no time zone or clock is involved. Weeks start on Monday.

export type ReportPeriod = 'day' | 'week' | 'month' | 'year';

export const REPORT_PERIODS: ReportPeriod[] = ['day', 'week', 'month', 'year'];

const DAY_MS = 24 * 60 * 60 * 1000;
const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isReportPeriod(value: unknown): value is ReportPeriod {
	return typeof value === 'string' && (REPORT_PERIODS as string[]).includes(value);
}

function toDate(key: string): Date | null {
	const m = KEY_RE.exec(key);
	if (!m) return null;
	const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
	// Rejects 2026-02-30 and the like, which Date.UTC would roll over.
	if (d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return null;
	return d;
}

function toKey(d: Date): string {
	return d.toISOString().slice(0, 10);
}

export function isDayKey(value: unknown): value is string {
	return typeof value === 'string' && toDate(value) !== null;
}

/** First and last day (both inclusive) of the period that holds `dayKey`. */
export function periodRange(period: ReportPeriod, dayKey: string): {from: string; to: string} {
	const d = toDate(dayKey);
	if (!d) throw new Error(`Invalid day key: ${dayKey}`);
	const y = d.getUTCFullYear();
	const m = d.getUTCMonth();
	if (period === 'day') return {from: dayKey, to: dayKey};
	if (period === 'week') {
		const sinceMonday = (d.getUTCDay() + 6) % 7;
		const monday = new Date(d.getTime() - sinceMonday * DAY_MS);
		return {from: toKey(monday), to: toKey(new Date(monday.getTime() + 6 * DAY_MS))};
	}
	if (period === 'month') {
		return {from: toKey(new Date(Date.UTC(y, m, 1))), to: toKey(new Date(Date.UTC(y, m + 1, 0)))};
	}
	return {from: `${y}-01-01`, to: `${y}-12-31`};
}

/** The first day of the period `steps` periods before (negative) or after `dayKey`'s. */
export function shiftPeriod(period: ReportPeriod, dayKey: string, steps: number): string {
	const {from} = periodRange(period, dayKey);
	const d = toDate(from) as Date;
	if (period === 'day') return toKey(new Date(d.getTime() + steps * DAY_MS));
	if (period === 'week') return toKey(new Date(d.getTime() + steps * 7 * DAY_MS));
	if (period === 'month') return toKey(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + steps, 1)));
	return `${d.getUTCFullYear() + steps}-01-01`;
}

/** Every day key from `from` to `to`, both inclusive. */
export function daysBetween(from: string, to: string): string[] {
	const start = toDate(from);
	const end = toDate(to);
	if (!start || !end) return [];
	const keys: string[] = [];
	for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) keys.push(toKey(new Date(t)));
	return keys;
}

/** The day after `dayKey`. */
export function nextDayKey(dayKey: string): string {
	const d = toDate(dayKey);
	if (!d) throw new Error(`Invalid day key: ${dayKey}`);
	return toKey(new Date(d.getTime() + DAY_MS));
}

/** YYYY-MM keys of the twelve months of a year. */
export function monthsOfYear(year: number): string[] {
	return Array.from({length: 12}, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
}
