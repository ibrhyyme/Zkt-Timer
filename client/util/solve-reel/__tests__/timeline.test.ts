import {createReelTimeline} from '../timeline';
import {startStateFromScramble, faceletsSolved} from '../../../../shared/util/solve/start_state';

const start = startStateFromScramble("R U")!;

describe('createReelTimeline', () => {
	const tl = createReelTimeline({
		startState: start,
		turns: [
			{turn: "U'", atMs: 0},
			{turn: "R'", atMs: 1000},
		],
		timeMs: 1500,
		measuredMs: 1500,
		phases: [
			{key: 'cross', durationMs: 600},
			{key: 'f2l', durationMs: 900},
		],
	});

	it('shows the scrambled cube and a zero clock before the start', () => {
		const f = tl.at(-2000);
		expect(f.elapsedMs).toBe(0);
		expect(f.facelets).toBe(start);
		expect(f.moves).toBe(0);
		expect(f.phaseIndex).toBe(0);
		expect(f.phaseMs).toEqual([0, null]);
	});

	it('applies the moves done by each moment', () => {
		expect(tl.at(500).moves).toBe(1);
		expect(tl.at(999).moves).toBe(1);
		expect(tl.at(1000).moves).toBe(2);
		expect(faceletsSolved(tl.at(1000).facelets)).toBe(true);
	});

	it('runs the current phase and freezes finished ones', () => {
		expect(tl.at(300)).toMatchObject({phaseIndex: 0, phaseMs: [300, null]});
		expect(tl.at(700)).toMatchObject({phaseIndex: 1, phaseMs: [600, 100]});
	});

	it('holds the final state after the stop', () => {
		const f = tl.at(4000);
		expect(f.elapsedMs).toBe(1500);
		expect(faceletsSolved(f.facelets)).toBe(true);
		expect(f.phaseIndex).toBe(2);
		expect(f.phaseMs).toEqual([600, 900]);
		expect(tl.totalMoves).toBe(2);
		expect(tl.finalTps).toBe(1.33);
	});

	it('keeps the live TPS at 0 over the first moves', () => {
		expect(tl.at(200).tps).toBe(0);
		expect(tl.at(500).tps).toBe(2);
	});

	it('takes TPS over the measured time, not the time added by the user', () => {
		const t = createReelTimeline({
			startState: start,
			turns: [
				{turn: "U'", atMs: 0},
				{turn: "R'", atMs: 1000},
			],
			timeMs: 1500,
			measuredMs: 1000,
		});
		expect(t.finalTps).toBe(2);
		expect(t.at(1500).tps).toBe(2);
	});

	it('passes over a skipped phase', () => {
		const t = createReelTimeline({
			startState: start,
			turns: [],
			timeMs: 1000,
			measuredMs: 1000,
			phases: [
				{key: 'oll', durationMs: 400},
				{key: 'pll', durationMs: 0, skipped: true},
				{key: 'auf', durationMs: 600},
			],
		});
		expect(t.at(500)).toMatchObject({phaseIndex: 2, phaseMs: [400, 0, 100]});
	});

	it('counts moves in HTM', () => {
		const t = createReelTimeline({
			startState: start,
			turns: [
				{turn: 'R', atMs: 0},
				{turn: 'R', atMs: 100},
			],
			timeMs: 200,
			measuredMs: 200,
		});
		expect(t.at(200).moves).toBe(1);
	});
});
