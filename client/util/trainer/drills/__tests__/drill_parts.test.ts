import {f2lSummary, flowSummary} from '../summary';
import {TurnClock} from '../turn_clock';
import type {DrillCase, F2LPair, FlowSolve} from '../types';

const caseOf = (category: string, name: string): DrillCase => ({category, subset: 'All', name, algorithm: 'R'});

describe('the time of a turn', () => {
	it("follows the cube's own clock when turns arrive late and in bunches", () => {
		const clock = new TurnClock();
		const late = [20, 90, 20, 160, 80, 20];
		const made = late.map((_, i) => i * 100);
		const read = made.map((time, i) => clock.read(50_000 + time + late[i], 900 + time));
		expect(read.map((time) => time - read[0])).toEqual(made);
	});

	it('is when it arrived without one, and never goes back', () => {
		const clock = new TurnClock();
		expect([clock.read(1000), clock.read(1100, null), clock.read(1050)]).toEqual([1000, 1100, 1100]);
	});

	it('goes on when the clock of the cube starts anew or runs slow', () => {
		const clock = new TurnClock();
		clock.read(100_000, 80_000);
		expect(clock.read(100_500, 100)).toBe(100_500);
		// One percent slow for ten minutes, a turn a second.
		const slow = new TurnClock();
		for (let i = 0; i < 600; i++) expect(i * 1000 - slow.read(i * 1000, i * 990)).toBeLessThanOrEqual(50);
	});
});

describe('the summary', () => {
	const solve = (oll: string, ollMs: number, pll: [string, number, number] | null, clean = true): FlowSolve => ({
		index: 1,
		oll: caseOf('OLL', oll),
		ollMs,
		pll: pll && {case: caseOf('PLL', pll[0]), recognitionMs: pll[1], solveMs: pll[2]},
		totalMs: ollMs + (pll ? pll[1] + pll[2] : 0),
		clean,
	});

	it('of OLL to PLL leaves a skipped PLL out of the PLL rows only', () => {
		const summary = flowSummary([
			solve('OLL 1', 1000, ['T perm', 500, 1500]),
			solve('OLL 2', 3000, null, false),
			solve('OLL 1', 2000, ['H perm', 700, 900]),
			solve('OLL 3', 1200, ['T perm', 700, 2500]),
			solve('OLL 4', 900, ['Z perm', 600, 1000]),
		]);
		expect(summary).toMatchObject({
			count: 5,
			clean: 4,
			worstMs: 4400,
			oll: {mean: 1620, best: 900},
			recognition: {mean: 625, best: 500},
			pll: {mean: 1475, best: 900},
			total: {best: 2500},
		});
		expect(summary.slowestOll.map((row) => [row.case.name, row.ms])).toEqual([['OLL 2', 3000], ['OLL 1', 1500], ['OLL 3', 1200]]);
		expect(summary.slowestPll[0]).toMatchObject({case: {name: 'T perm'}, recognitionMs: 600, solveMs: 2000, ms: 2600});
	});

	it('of endless F2L leaves pairs without a name out of the slowest, and the first out of the wait', () => {
		const pair = (name: string | null, waitMs: number | null, solveMs: number, turns: number | null): F2LPair => ({
			index: 1,
			slot: 'front_right',
			case: name === null ? null : caseOf('F2L', name),
			waitMs,
			solveMs,
			totalMs: (waitMs ?? 0) + solveMs,
			turns,
			caseTurns: name === null ? null : 7,
		});
		const summary = f2lSummary([pair('A', null, 1000, 8), pair(null, 400, 9000, 20), pair('A', 600, 2400, 11), pair('B', 200, 1000, 7)], 2);
		expect(summary).toMatchObject({count: 4, broken: 2, worstMs: 9400, wait: {mean: 400, best: 200}, solve: {best: 1000}});
		expect(summary.slowest).toEqual([
			{case: caseOf('F2L', 'A'), ms: 2000, turns: 11, caseTurns: 7},
			{case: caseOf('F2L', 'B'), ms: 1200, turns: 7, caseTurns: 7},
		]);
	});

	it('of nothing is empty', () => {
		const none = {mean: null, best: null};
		expect(flowSummary([])).toEqual({count: 0, clean: 0, worstMs: null, oll: none, recognition: none, pll: none, total: none, slowestOll: [], slowestPll: []});
		expect(f2lSummary([], 0)).toMatchObject({count: 0, worstMs: null, slowest: []});
	});
});
