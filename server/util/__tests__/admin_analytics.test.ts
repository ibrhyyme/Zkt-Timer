import {buildRetention, cohortWeekKeys, deviceKind, shapeDevices} from '../admin_analytics';

describe('cohortWeekKeys', () => {
	it('lists Mondays oldest first, ending with the running week', () => {
		const keys = cohortWeekKeys('2026-12-07', 3);
		expect(keys).toEqual(['2026-11-23', '2026-11-30', '2026-12-07']);
	});

	it('crosses a year boundary', () => {
		expect(cohortWeekKeys('2027-01-04', 2)).toEqual(['2026-12-28', '2027-01-04']);
	});
});

describe('buildRetention', () => {
	const weeks = ['2026-10-05', '2026-11-30', '2026-12-07'];
	const rows = buildRetention(
		weeks,
		[
			{week: '2026-10-05', size: 10},
			{week: '2026-11-30', size: 4},
		],
		[
			{week: '2026-10-05', offset: 1, count: 5},
			{week: '2026-10-05', offset: 8, count: 2},
			{week: '2026-11-30', offset: 1, count: 1},
		],
		'2026-12-07'
	);

	it('fills finished weeks, a missing count being zero', () => {
		expect(rows[0].size).toBe(10);
		expect(rows[0].cells.map((c) => c.active)).toEqual([5, 0, 0, 2]);
		expect(rows[0].cells[0].rate).toBeCloseTo(0.5);
		expect(rows[0].cells[3].rate).toBeCloseTo(0.2);
	});

	it('leaves a week that has not ended empty, not zero', () => {
		// Cohort of 30 Nov: one week later is 7 Dec, the running week.
		expect(rows[1].cells.map((c) => c.active)).toEqual([null, null, null, null]);
	});

	it('keeps an empty cohort row with no rates', () => {
		expect(rows[2]).toEqual({
			week: '2026-12-07',
			size: 0,
			cells: [1, 2, 4, 8].map((offset) => ({offset, active: null, rate: null})),
		});
	});

	it('counts a cell once the activity week has ended', () => {
		const [row] = buildRetention(['2026-11-23'], [{week: '2026-11-23', size: 2}], [], '2026-12-07');
		// +1 week = 30 Nov, over; +2 weeks = 7 Dec, running.
		expect(row.cells.map((c) => c.active)).toEqual([0, null, null, null]);
		expect(row.cells[0].rate).toBe(0);
	});
});

describe('deviceKind', () => {
	it('classifies one platform, several, or none', () => {
		expect(deviceKind('web', ['web'])).toBe('web');
		expect(deviceKind('ios', ['web', 'ios'])).toBe('multiple');
		expect(deviceKind(null, [])).toBe('unknown');
		expect(deviceKind('android', [])).toBe('android');
		expect(deviceKind(null, null)).toBe('unknown');
	});
});

describe('shapeDevices', () => {
	it('returns every class in a fixed order and merges repeats', () => {
		expect(
			shapeDevices([
				{kind: 'ios', count: 2},
				{kind: 'web', count: 5},
				{kind: 'ios', count: 1},
			])
		).toEqual([
			{kind: 'web', count: 5},
			{kind: 'android', count: 0},
			{kind: 'ios', count: 3},
			{kind: 'multiple', count: 0},
			{kind: 'unknown', count: 0},
		]);
	});
});
