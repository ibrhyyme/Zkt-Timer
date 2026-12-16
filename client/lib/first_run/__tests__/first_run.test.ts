import { FirstRunState, LABEL_HEIGHT_PX, labelAfterSolve, labelOffset, labelWhenIdle, parseFirstRun } from '../first_run';

const at = (solves: number, extra: Partial<FirstRunState> = {}): FirstRunState => ({
	newcomer: true,
	solves,
	labels: [],
	...extra,
});

describe('labelAfterSolve', () => {
	it('names the menu after the 2nd solve and the timer types after the 3rd', () => {
		expect(labelAfterSolve(at(1), [])).toBeNull();
		expect(labelAfterSolve(at(2), [])).toBe('right');
		expect(labelAfterSolve(at(3, { labels: ['right'] }), [])).toBe('left');
		expect(labelAfterSolve(at(4, { labels: ['right', 'left'] }), [])).toBeNull();
	});

	it('catches up one at a time when a label had no chance to show', () => {
		expect(labelAfterSolve(at(3), [])).toBe('right');
		expect(labelAfterSolve(at(4, { labels: ['right'] }), [])).toBe('left');
	});

	it('leaves a drawer the user found alone', () => {
		expect(labelAfterSolve(at(2), ['right'])).toBeNull();
		expect(labelAfterSolve(at(3), ['right'])).toBe('left');
		expect(labelAfterSolve(at(3), ['right', 'left'])).toBeNull();
	});

	it('stays out of the way of a welcome card', () => {
		expect(labelAfterSolve(at(5), [])).toBeNull();
		expect(labelAfterSolve(at(6), [])).toBe('right');
	});

	it('says nothing to someone who is not new', () => {
		expect(labelAfterSolve(at(2, { newcomer: false }), [])).toBeNull();
	});
});

describe('labelWhenIdle', () => {
	it('only before the first solve, once, and not when the menu was opened', () => {
		expect(labelWhenIdle(at(0), [])).toBe(true);
		expect(labelWhenIdle(at(1), [])).toBe(false);
		expect(labelWhenIdle(at(0, { labels: ['right'] }), [])).toBe(false);
		expect(labelWhenIdle(at(0), ['right'])).toBe(false);
		expect(labelWhenIdle(at(0, { newcomer: false }), [])).toBe(false);
	});
});

describe('labelOffset', () => {
	const box = (notch: number, digits: { top: number; bottom: number }) => {
		const middle = notch + labelOffset(notch, digits);
		return { top: middle - LABEL_HEIGHT_PX / 2, bottom: middle + LABEL_HEIGHT_PX / 2 };
	};

	it('never covers the digits and takes the nearer side', () => {
		// 390x844: the digits sit a little under the notch's middle. 360x640: well above it.
		expect(box(422, { top: 391, bottom: 464 }).bottom).toBeLessThan(391);
		expect(box(320, { top: 240, bottom: 313 }).top).toBeGreaterThan(313);
	});

	it('stays level with a notch moved away from the digits', () => {
		expect(labelOffset(150, { top: 391, bottom: 464 })).toBe(0);
		expect(labelOffset(422, null)).toBe(0);
	});
});

describe('parseFirstRun', () => {
	it('reads back what was stored and refuses the rest', () => {
		const state = at(2, { labels: ['right'] });
		expect(parseFirstRun(JSON.stringify(state))).toEqual(state);
		expect(parseFirstRun(null)).toBeNull();
		expect(parseFirstRun('{')).toBeNull();
		expect(parseFirstRun('{"solves":1}')).toBeNull();
		expect(parseFirstRun('{"newcomer":true,"solves":1,"labels":["up","left"]}')?.labels).toEqual(['left']);
	});
});
