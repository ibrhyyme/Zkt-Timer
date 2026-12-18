// Shaping for the activity report modal: the period's rows with empty days filled in,
// the busiest row, and navigation limits. Pure, tested in __tests__/activity_report.test.ts.
import {daysBetween, monthsOfYear, periodRange, ReportPeriod, shiftPeriod} from '../../../../shared/util/report_period';

export interface ActivityBucket {
	key: string;
	members: number;
	anon: number;
	member_minutes: number;
	solves: number;
	signups: number;
}

export interface ActivityRow extends ActivityBucket {
	/** Members plus anonymous devices of this day or month. */
	total: number;
}

/** A row selects a smaller period when clicked: a day of a week or month, a month of a year. */
export type DrillTarget = {period: ReportPeriod; date: string};

const EMPTY = {members: 0, anon: 0, member_minutes: 0, solves: 0, signups: 0};

/**
 * Every day of a week or month, every month of a year, up to today: a day without
 * activity is a zero row, a day still to come is left out. A single day has no rows.
 */
export function activityRows(period: ReportPeriod, from: string, to: string, buckets: ActivityBucket[], todayKey: string): ActivityRow[] {
	if (period === 'day') return [];
	const keys =
		period === 'year'
			? monthsOfYear(Number(from.slice(0, 4))).filter((k) => k <= todayKey.slice(0, 7))
			: daysBetween(from, to).filter((k) => k <= todayKey);
	const byKey = new Map(buckets.map((b) => [b.key, b]));
	return keys.map((key) => {
		const b = byKey.get(key) ?? {key, ...EMPTY};
		return {...b, key, total: b.members + b.anon};
	});
}

/** The row with the most of `field`, the earliest on a tie; null when every row is zero. */
export function busiestRow(rows: ActivityRow[], field: 'total' | 'solves'): ActivityRow | null {
	let best: ActivityRow | null = null;
	for (const r of rows) {
		if (r[field] > 0 && (!best || r[field] > best[field])) best = r;
	}
	return best;
}

/** Where a row leads: a day opens that day, a month opens that month. */
export function drillTarget(period: ReportPeriod, key: string): DrillTarget | null {
	if (period === 'week' || period === 'month') return {period: 'day', date: key};
	if (period === 'year') return {period: 'month', date: `${key}-01`};
	return null;
}

/** True while the period holding `date` also holds today. */
export function isCurrentPeriod(period: ReportPeriod, date: string, todayKey: string): boolean {
	const {from, to} = periodRange(period, date);
	return from <= todayKey && todayKey <= to;
}

/** The next period has started already (the report never opens the future). */
export function canGoForward(period: ReportPeriod, date: string, todayKey: string): boolean {
	return shiftPeriod(period, date, 1) <= todayKey;
}
