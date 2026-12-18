import {activityRows, busiestRow, canGoForward, drillTarget, isCurrentPeriod} from '../activity_report';

const bucket = (key: string, members: number, anon: number, solves = 0) => ({
	key,
	members,
	anon,
	member_minutes: members * 10,
	solves,
	signups: 0,
});

describe('activityRows', () => {
	it('fills the empty days of a month and stops at today', () => {
		const rows = activityRows('month', '2026-12-01', '2026-12-31', [bucket('2026-12-02', 3, 4)], '2026-12-05');
		expect(rows.map((r) => r.key)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
		expect(rows[0]).toMatchObject({members: 0, anon: 0, total: 0});
		expect(rows[1]).toMatchObject({members: 3, anon: 4, total: 7, member_minutes: 30});
	});

	it('lists a finished week whole', () => {
		expect(activityRows('week', '2026-12-07', '2026-12-13', [], '2026-12-18')).toHaveLength(7);
	});

	it('lists the months of a year up to this month', () => {
		const rows = activityRows('year', '2026-01-01', '2026-12-31', [bucket('2026-03', 1, 1)], '2026-04-10');
		expect(rows.map((r) => r.key)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
		expect(rows[2].total).toBe(2);
	});

	it('has no rows for a single day', () => {
		expect(activityRows('day', '2026-12-18', '2026-12-18', [], '2026-12-18')).toEqual([]);
	});
});

describe('busiestRow', () => {
	it('picks the highest, the earliest on a tie, none when all are zero', () => {
		const rows = activityRows(
			'week',
			'2026-12-14',
			'2026-12-20',
			[bucket('2026-12-15', 5, 5, 100), bucket('2026-12-17', 6, 4, 300), bucket('2026-12-18', 2, 1, 300)],
			'2026-12-20',
		);
		expect(busiestRow(rows, 'total')?.key).toBe('2026-12-15');
		expect(busiestRow(rows, 'solves')?.key).toBe('2026-12-17');
		expect(busiestRow(activityRows('week', '2026-12-07', '2026-12-13', [], '2026-12-18'), 'total')).toBeNull();
	});
});

describe('navigation', () => {
	it('drills a day of a week or month into that day, a month of a year into that month', () => {
		expect(drillTarget('month', '2026-12-05')).toEqual({period: 'day', date: '2026-12-05'});
		expect(drillTarget('year', '2026-03')).toEqual({period: 'month', date: '2026-03-01'});
		expect(drillTarget('day', '2026-12-05')).toBeNull();
	});

	it('knows the current period and never moves into the future', () => {
		expect(isCurrentPeriod('week', '2026-12-14', '2026-12-18')).toBe(true);
		expect(isCurrentPeriod('month', '2026-11-30', '2026-12-18')).toBe(false);
		expect(canGoForward('month', '2026-11-01', '2026-12-18')).toBe(true);
		expect(canGoForward('month', '2026-12-01', '2026-12-18')).toBe(false);
		expect(canGoForward('day', '2026-12-17', '2026-12-18')).toBe(true);
		expect(canGoForward('day', '2026-12-18', '2026-12-18')).toBe(false);
	});
});
