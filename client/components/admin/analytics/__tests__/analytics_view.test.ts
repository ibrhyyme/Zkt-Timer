import {featureRows, retentionShade, shareOf} from '../analytics_view';

const rows = [
	{category: 'timer', minutes_7: 40, members_7: 3, minutes_30: 100, members_30: 5},
	{category: 'trainer', minutes_7: 0, members_7: 0, minutes_30: 120, members_30: 2},
	{category: 'stats', minutes_7: 40, members_7: 4, minutes_30: 50, members_30: 4},
];

describe('featureRows', () => {
	it('picks the period, drops unused rows and sorts by minutes then members', () => {
		expect(featureRows(rows, 7)).toEqual([
			{category: 'stats', minutes: 40, members: 4},
			{category: 'timer', minutes: 40, members: 3},
		]);
		expect(featureRows(rows, 30).map((r) => r.category)).toEqual(['trainer', 'timer', 'stats']);
	});
});

describe('shareOf', () => {
	it('is zero against an empty total', () => {
		expect(shareOf(3, 0)).toBe(0);
		expect(shareOf(1, 4)).toBe(0.25);
	});
});

describe('retentionShade', () => {
	it('runs one hue from faint to strong against the best rate, clamped', () => {
		expect(retentionShade(0, 0.5)).toBe('rgba(var(--primary-color), 0.060)');
		expect(retentionShade(0.5, 0.5)).toBe('rgba(var(--primary-color), 0.550)');
		expect(retentionShade(0.25, 0.5)).toBe('rgba(var(--primary-color), 0.305)');
		expect(retentionShade(0.9, 0.5)).toBe(retentionShade(0.5, 0.5));
	});

	it('falls back to an absolute scale when there is no best rate', () => {
		expect(retentionShade(1, 0)).toBe('rgba(var(--primary-color), 0.550)');
	});
});
