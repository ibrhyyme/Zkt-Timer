import type {OffsetSpan} from './country_time_zones';

export interface SolveStreak {
	days: number;
	/** Solves inside the streak. */
	solves: number;
}

const QUARTER_S = 15 * 60;
const DAY_S = 24 * 60 * 60;

/**
 * `quarters` are quarters of an hour since the Unix epoch, `solves` how many solves each had.
 *
 * Days in a row with a solve on one clock, counted back from today, or from yesterday when
 * today has none yet. Every clock is a whole number of quarters from UTC, so no quarter
 * is split between two days.
 */
export function currentStreak(
	quarters: number[],
	solves: number[],
	clock: OffsetSpan[],
	now: number
): SolveStreak {
	const dayOf = (seconds: number) => {
		const span = clock.find((s) => seconds * 1000 < s.to) ?? clock[clock.length - 1];
		return Math.floor((seconds + span.offset) / DAY_S);
	};
	const perDay = new Map<number, number>();
	quarters.forEach((quarter, i) => {
		const day = dayOf(quarter * QUARTER_S);
		perDay.set(day, (perDay.get(day) ?? 0) + solves[i]);
	});
	const streak = {days: 0, solves: 0};
	const today = dayOf(now / 1000);
	for (let day = perDay.has(today) ? today : today - 1; perDay.has(day); day--) {
		streak.days += 1;
		streak.solves += perDay.get(day)!;
	}
	return streak;
}
