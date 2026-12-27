import {addClicks, clickTimes} from '../turn_sound';

const RATE = 48000;
const track = (times: number[], sec = 2) => {
	const planes = [new Float32Array(sec * RATE), new Float32Array(sec * RATE)];
	addClicks(planes, times, RATE);
	return planes;
};
const peak = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('turn_sound', () => {
	it('clicks once for the two halves of a slice', () => {
		expect(clickTimes([0.5, 0.52, 0.7, 0.75, 0.9])).toEqual([0.5, 0.7, 0.9]);
	});

	it('is quiet, on both channels, and silent between the turns', () => {
		const [left, right] = track([0.5, 1.5]);
		expect(peak(left)).toBeGreaterThan(0.05);
		expect(peak(left)).toBeLessThanOrEqual(0.091);
		expect(right).toEqual(left);
		expect(peak(left.slice(0, 0.5 * RATE))).toBe(0);
		expect(peak(left.slice(0.6 * RATE, 1.5 * RATE))).toBe(0);
	});

	it('softens fast turns, makes no two alike, and repeats itself exactly', () => {
		const times = Array.from({length: 12}, (_, i) => 0.2 + i * 0.07);
		const [fast] = track(times);
		const [slow] = track([0.2, 0.7, 1.2]);
		const at = (a: Float32Array, sec: number) => a.slice(Math.round(sec * RATE), Math.round((sec + 0.035) * RATE));
		expect(peak(fast.slice(0.26 * RATE))).toBeLessThan(peak(slow));
		expect(at(slow, 0.2)).not.toEqual(at(slow, 0.7));
		expect(track(times)[0]).toEqual(fast);
	});

	it('stays inside the track', () => {
		const planes = track([-0.01, 0, 1.99, 5]);
		expect(planes[0]).toHaveLength(2 * RATE);
		expect(planes[0].every(Number.isFinite)).toBe(true);
	});
});
