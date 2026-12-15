import {dashboardWindows, fillDailySeries, istanbulDayKey, recentIstanbulDays} from '../dashboard_windows';

// Istanbul is UTC+3 all year.
const at = (iso: string) => new Date(iso);

describe('dashboardWindows', () => {
	it('compares today so far with yesterday up to the same hour', () => {
		const w = dashboardWindows(at('2026-12-10T11:30:00Z')); // 14:30 Istanbul, Thursday
		expect(w.day.current.start.toISOString()).toBe('2026-12-09T21:00:00.000Z');
		expect(w.day.current.end.toISOString()).toBe('2026-12-10T11:30:00.000Z');
		expect(w.day.previous.start.toISOString()).toBe('2026-12-08T21:00:00.000Z');
		expect(w.day.previous.end.toISOString()).toBe('2026-12-09T11:30:00.000Z');
	});

	it('starts the week on Monday and shifts it back seven days', () => {
		const w = dashboardWindows(at('2026-12-10T11:30:00Z'));
		expect(w.week.current.start.toISOString()).toBe('2026-12-06T21:00:00.000Z'); // Mon 7 Dec
		expect(w.week.previous.start.toISOString()).toBe('2026-11-29T21:00:00.000Z');
		expect(w.week.previous.end.toISOString()).toBe('2026-12-03T11:30:00.000Z');
	});

	it('runs last month as far as this month has run', () => {
		const w = dashboardWindows(at('2026-12-10T11:30:00Z'));
		expect(w.month.current.start.toISOString()).toBe('2026-11-30T21:00:00.000Z');
		expect(w.month.previous.start.toISOString()).toBe('2026-10-31T21:00:00.000Z');
		expect(w.month.previous.end.toISOString()).toBe('2026-11-10T11:30:00.000Z');
	});

	it('stops the previous window at the end of a shorter month', () => {
		const w = dashboardWindows(at('2026-03-31T09:00:00Z')); // 31 March, February has 28 days
		expect(w.month.previous.start.toISOString()).toBe('2026-01-31T21:00:00.000Z');
		expect(w.month.previous.end.toISOString()).toBe('2026-02-28T21:00:00.000Z');
	});

	it('starts the year at Istanbul midnight on 1 January, even before UTC gets there', () => {
		const w = dashboardWindows(at('2026-12-31T22:30:00Z')); // 01:30 on 1 Jan 2027 in Istanbul
		expect(w.year.start.toISOString()).toBe('2026-12-31T21:00:00.000Z');
		expect(w.year.end.toISOString()).toBe('2026-12-31T22:30:00.000Z');
	});
});

describe('daily series', () => {
	it('keys a day on the Istanbul calendar', () => {
		expect(istanbulDayKey(at('2026-12-09T21:30:00Z'))).toBe('2026-12-10');
		expect(istanbulDayKey(at('2026-12-09T20:30:00Z'))).toBe('2026-12-09');
	});

	it('lists the last days oldest first, ending today', () => {
		const {start, keys} = recentIstanbulDays(30, at('2026-12-10T11:30:00Z'));
		expect(keys).toHaveLength(30);
		expect(keys[0]).toBe('2026-11-11');
		expect(keys[29]).toBe('2026-12-10');
		expect(start.toISOString()).toBe('2026-11-10T21:00:00.000Z');
	});

	it('fills days without rows with zero', () => {
		const series = fillDailySeries(['2026-12-08', '2026-12-09', '2026-12-10'], [{day: '2026-12-09', count: 4}]);
		expect(series).toEqual([
			{day: '2026-12-08', count: 0},
			{day: '2026-12-09', count: 4},
			{day: '2026-12-10', count: 0},
		]);
	});
});
