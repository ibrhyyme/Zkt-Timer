import {daysBetween, isDayKey, monthsOfYear, nextDayKey, periodRange, shiftPeriod} from '../report_period';

describe('periodRange', () => {
	it('keeps a day as itself', () => {
		expect(periodRange('day', '2026-12-18')).toEqual({from: '2026-12-18', to: '2026-12-18'});
	});

	it('runs a week Monday to Sunday', () => {
		// 2026-12-18 is a Friday.
		expect(periodRange('week', '2026-12-18')).toEqual({from: '2026-12-14', to: '2026-12-20'});
		expect(periodRange('week', '2026-12-14')).toEqual({from: '2026-12-14', to: '2026-12-20'});
		expect(periodRange('week', '2026-12-20')).toEqual({from: '2026-12-14', to: '2026-12-20'});
	});

	it('crosses a year inside a week', () => {
		expect(periodRange('week', '2027-01-01')).toEqual({from: '2026-12-28', to: '2027-01-03'});
	});

	it('ends a month on its last day, February of a leap year included', () => {
		expect(periodRange('month', '2026-12-18')).toEqual({from: '2026-12-01', to: '2026-12-31'});
		expect(periodRange('month', '2028-02-10')).toEqual({from: '2028-02-01', to: '2028-02-29'});
		expect(periodRange('month', '2027-02-10')).toEqual({from: '2027-02-01', to: '2027-02-28'});
	});

	it('covers a whole year', () => {
		expect(periodRange('year', '2026-06-15')).toEqual({from: '2026-01-01', to: '2026-12-31'});
	});

	it('refuses a day that does not exist', () => {
		expect(() => periodRange('day', '2026-02-30')).toThrow();
	});
});

describe('shiftPeriod', () => {
	it('moves by whole periods and lands on the first day', () => {
		expect(shiftPeriod('day', '2026-12-31', 1)).toBe('2027-01-01');
		expect(shiftPeriod('week', '2026-12-18', -1)).toBe('2026-12-07');
		expect(shiftPeriod('month', '2026-03-31', -1)).toBe('2026-02-01');
		expect(shiftPeriod('month', '2026-12-18', 1)).toBe('2027-01-01');
		expect(shiftPeriod('year', '2026-12-18', -1)).toBe('2025-01-01');
	});
});

describe('day helpers', () => {
	it('lists the days between two keys, both ends included', () => {
		expect(daysBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
		expect(daysBetween('2026-12-02', '2026-12-01')).toEqual([]);
	});

	it('gives the next day and the months of a year', () => {
		expect(nextDayKey('2026-12-31')).toBe('2027-01-01');
		expect(monthsOfYear(2026)[0]).toBe('2026-01');
		expect(monthsOfYear(2026)[11]).toBe('2026-12');
	});

	it('validates day keys', () => {
		expect(isDayKey('2026-12-18')).toBe(true);
		expect(isDayKey('2026-13-01')).toBe(false);
		expect(isDayKey('18.12.2026')).toBe(false);
		expect(isDayKey(20261218)).toBe(false);
	});
});
