import {computeDelta, summarizeSeries} from '../dashboard_delta';

describe('computeDelta', () => {
	it('prints a rounded percentage against the previous period', () => {
		expect(computeDelta(112, 100)).toEqual({direction: 'up', label: '+12%'});
		expect(computeDelta(97, 100)).toEqual({direction: 'down', label: '-3%'});
	});

	it('is flat when nothing changed, zero against zero included', () => {
		expect(computeDelta(5, 5)).toEqual({direction: 'flat', label: '0%'});
		expect(computeDelta(0, 0)).toEqual({direction: 'flat', label: '0%'});
	});

	it('prints the plain difference when the previous period was zero', () => {
		expect(computeDelta(4, 0)).toEqual({direction: 'up', label: '+4'});
	});

	it('marks a change smaller than one percent instead of printing 0%', () => {
		expect(computeDelta(1001, 1000)).toEqual({direction: 'up', label: '+<1%'});
	});

	it('reaches -100% when the count drops to zero', () => {
		expect(computeDelta(0, 8)).toEqual({direction: 'down', label: '-100%'});
	});
});

describe('summarizeSeries', () => {
	it('takes the peak over every day and the mean over finished days', () => {
		expect(summarizeSeries([10, 20, 30, 2])).toEqual({max: 30, average: 20});
	});

	it('handles an empty or one-day series', () => {
		expect(summarizeSeries([])).toEqual({max: 0, average: 0});
		expect(summarizeSeries([7])).toEqual({max: 7, average: 7});
	});
});
