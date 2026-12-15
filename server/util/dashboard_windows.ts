// Time windows for the admin dashboard's "compared with the previous period" figures.
// A running period is compared with the same stretch of the one before it (today so far
// against yesterday up to this hour), never with a whole finished period: by morning a
// full yesterday would make every day look like a collapse.

import {todayBoundsIstanbul, thisWeekBoundsIstanbul, thisMonthBoundsIstanbul, monthBoundsIstanbul} from './calendar_window';

const DAY_MS = 24 * 60 * 60 * 1000;
const TZ = 'Europe/Istanbul';

export interface TimeWindow {
	start: Date;
	end: Date;
}

export interface ComparedWindow {
	current: TimeWindow;
	previous: TimeWindow;
}

export interface DashboardWindows {
	day: ComparedWindow;
	week: ComparedWindow;
	month: ComparedWindow;
	/** The running Istanbul calendar year. No comparison: nothing goes back a whole year. */
	year: TimeWindow;
}

function shifted(start: Date, now: Date, back: number): ComparedWindow {
	return {
		current: {start, end: now},
		previous: {start: new Date(start.getTime() - back), end: new Date(now.getTime() - back)},
	};
}

export function dashboardWindows(now: Date = new Date()): DashboardWindows {
	const {start: dayStart} = todayBoundsIstanbul(now);
	const {start: weekStart} = thisWeekBoundsIstanbul(now);
	const {start: monthStart} = thisMonthBoundsIstanbul(now);

	// Last month from its first day, as far into it as this month has run. A short
	// month ends early: on the 31st the previous window stops at that month's end.
	const {start: prevMonthStart} = thisMonthBoundsIstanbul(new Date(monthStart.getTime() - 1));
	const elapsed = now.getTime() - monthStart.getTime();
	const prevMonthEnd = new Date(Math.min(prevMonthStart.getTime() + elapsed, monthStart.getTime()));

	return {
		day: shifted(dayStart, now, DAY_MS),
		week: shifted(weekStart, now, 7 * DAY_MS),
		month: {
			current: {start: monthStart, end: now},
			previous: {start: prevMonthStart, end: prevMonthEnd},
		},
		year: {start: monthBoundsIstanbul(Number(istanbulDayKey(now).slice(0, 4)), 1).start, end: now},
	};
}

const dayKeyFormat = new Intl.DateTimeFormat('en-CA', {timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'});

/** YYYY-MM-DD of the Istanbul calendar day the instant falls on. */
export function istanbulDayKey(d: Date): string {
	return dayKeyFormat.format(d);
}

/** The last `days` Istanbul days ending today, oldest first, and the instant the first one starts. */
export function recentIstanbulDays(days: number, now: Date = new Date()): {start: Date; keys: string[]} {
	const {start: today} = todayBoundsIstanbul(now);
	const start = new Date(today.getTime() - (days - 1) * DAY_MS);
	const keys: string[] = [];
	// Noon of each day, so the key never depends on where midnight falls.
	for (let i = 0; i < days; i++) keys.push(istanbulDayKey(new Date(start.getTime() + i * DAY_MS + DAY_MS / 2)));
	return {start, keys};
}

/** One count per day key, zero for a day with no rows. */
export function fillDailySeries(keys: string[], rows: {day: string; count: number}[]): {day: string; count: number}[] {
	const byDay = new Map(rows.map((r) => [r.day, r.count]));
	return keys.map((day) => ({day, count: byDay.get(day) ?? 0}));
}
