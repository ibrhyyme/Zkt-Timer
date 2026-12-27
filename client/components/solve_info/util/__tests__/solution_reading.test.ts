import {readPlainSolution, readSolution, solutionParts} from '../solution_reading';
import {getStepCaseName} from '../consts';

// Scramble undoing the solve below; the cross "step" and the last step split at D.
const solve: any = {
	id: 'x',
	scramble: "D' R U R' U'",
	smart_turns: "U@300 R@500 U'@700 R'@900 D@1500",
	solve_method_steps: [
		{step_name: 'cross', step_index: 0, turns: "U R U' R'", total_time: 0.9, turn_count: 4},
		{step_name: 'pll', step_index: 1, turns: 'D', total_time: 0.6, turn_count: 1},
	],
};

describe('solution_reading', () => {
	it('writes a solve without a gyro plainly, each move with the turn and time it was made at', () => {
		const reading = readPlainSolution(solve, solutionParts(solve))!;
		expect(reading.stepNames).toEqual(['cross', 'pll']);
		expect(reading.byStep.map((s) => s.length)).toEqual([4, 1]);
		expect(reading.byStep.flat().map((k) => k.t)).toEqual([300, 500, 700, 900, 1500]);
		expect(reading.moves.map((m) => m.move)).toEqual(['U', 'R', "U'", "R'", 'D']);
		expect(reading.t0).toBe(300);
	});

	it('reads a gyro solve onto the same turns', () => {
		const reading = readSolution(solve, solutionParts(solve), null)!;
		expect(reading.moves.map((m) => m.move).join(' ')).toBe("U R U' R' D");
		expect(reading.offsets[0]).toBe(0);
	});

	it('has no reading without the turns', () => {
		const bare = {...solve, smart_turns: null};
		expect(readPlainSolution(bare, solutionParts(bare))).toBeNull();
		expect(readSolution(bare, solutionParts(bare), null)).toBeNull();
	});
});

describe('getStepCaseName', () => {
	it('gives the name the card writes, nothing for an unknown case or another step', () => {
		expect(getStepCaseName({step_name: 'oll', oll_case_key: '333_oll_23', pll_case_key: null})).toBe('23');
		expect(getStepCaseName({step_name: 'pll', oll_case_key: null, pll_case_key: null})).toBeNull();
		expect(getStepCaseName({step_name: 'f2l_1', oll_case_key: null, pll_case_key: null})).toBeNull();
	});
});
