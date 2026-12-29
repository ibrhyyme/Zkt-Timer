import {keepViewAngle, readViewAngle, TRAINER_VIEW} from '../view_angle';

const kept: Record<string, string> = {};
beforeAll(() => {
	Object.assign(globalThis, {
		localStorage: {
			getItem: (key: string) => kept[key] ?? null,
			setItem: (key: string, value: string) => (kept[key] = value),
			removeItem: (key: string) => delete kept[key],
		},
	});
});
beforeEach(() => Object.keys(kept).forEach((key) => delete kept[key]));

describe('the angle the trainer sees the cube from', () => {
	it('is its own until the pad gave another, and again after that one is dropped', () => {
		expect(readViewAngle()).toEqual({tilt: 34, turn: 27});
		keepViewAngle({tilt: 10.5, turn: -12});
		expect(readViewAngle()).toEqual({tilt: 10.5, turn: -12});
		keepViewAngle(null);
		expect(readViewAngle()).toBe(TRAINER_VIEW);
		expect(kept).toEqual({});
	});

	it('is its own when what is stored is no angle', () => {
		for (const broken of ['{', 'null', '[]', '{"tilt":34}', '{"tilt":null,"turn":3}', '{"tilt":"34","turn":27}']) {
			kept.trainer_view_angle = broken;
			expect(readViewAngle()).toBe(TRAINER_VIEW);
		}
	});
});
