import {countryClocks} from '../country_time_zones';
import {currentStreak} from '../solve_streak';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 29, 12);

/** One solve at each moment. */
const streak = (country: string, times: number[], now = NOW) =>
	countryClocks(country, now - 60 * DAY, now + DAY)
		.map((clock) => currentStreak(times.map((t) => Math.floor(t / (HOUR / 4))), times.map(() => 1), clock, now))
		.reduce((a, b) => (b.days > a.days ? b : a)).days;

/** Noon UTC, `ago` days back. */
const noon = (...ago: number[]) => ago.map((d) => NOW - d * DAY);

describe('currentStreak', () => {
	it('counts back from today', () => {
		expect(streak('TR', noon(0, 1, 2))).toBe(3);
	});

	it('is not broken by a today without a solve yet', () => {
		expect(streak('TR', noon(1, 2, 3))).toBe(3);
	});

	it('is over after one missed day, however many days came before', () => {
		expect(streak('TR', noon(2, 3, 4, 5, 6))).toBe(0);
		expect(streak('TR', noon(0, 1, 3, 4, 5))).toBe(2);
	});

	it('adds up the solves of the streak only', () => {
		const [clock] = countryClocks('TR', NOW - 60 * DAY, NOW + DAY);
		const quarters = noon(0, 1, 3).map((t) => t / (HOUR / 4));
		expect(currentStreak(quarters, [5, 7, 100], clock, NOW)).toEqual({days: 2, solves: 12});
	});

	it('cuts days on the member\'s own clock', () => {
		// Manila (+8): 00:30 one day and 23:30 the next, by turns. Istanbul would see gaps.
		const midnight = Date.UTC(2026, 11, 28, 16);
		const times = [1, 2, 3, 4, 5, 6].map((d) => midnight - d * DAY + (d % 2 ? 0.5 : 23.5) * HOUR);
		expect(streak('PH', times)).toBe(6);
		expect(streak('NONE', times)).toBeLessThan(6);
	});
});

describe('countryClocks', () => {
	const year = [Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31)] as const;
	const offsets = (country: string | null) => countryClocks(country, ...year).map((c) => c.map((s) => s.offset / 3600));

	it('knows half hour clocks and falls back to Istanbul', () => {
		expect(offsets('IN')).toEqual([[5.5]]);
		for (const unknown of ['NONE', 'T1', 'XX', '', null]) expect(offsets(unknown)).toEqual([[3]]);
	});

	it('gives Kosovo the clock of Belgrade, not Istanbul', () => {
		expect(offsets('XK')).toEqual([[1, 2, 1]]);
	});

	it('changes the clock at the right minute', () => {
		const [berlin, ...rest] = countryClocks('DE', ...year);
		expect(rest).toEqual([]);
		expect(berlin.map((s) => [new Date(s.from).toISOString(), s.offset / 3600])).toEqual([
			['2026-01-01T00:00:00.000Z', 1],
			['2026-03-29T01:00:00.000Z', 2],
			['2026-10-25T01:00:00.000Z', 1],
		]);
	});

	it('gives each clock of a large country once', () => {
		const us = offsets('US');
		expect(us).toContainEqual([-5, -4, -5]);
		expect(us).toContainEqual([-8, -7, -8]);
		expect(new Set(us.map((c) => c.join())).size).toBe(us.length);
	});
});
