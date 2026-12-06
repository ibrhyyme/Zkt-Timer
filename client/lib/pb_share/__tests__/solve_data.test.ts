import { averagePhases, phaseLabel, sharedCubeId, smartStats, solvePhases, solveTurns } from '../solve_data';

const cfop = (cross: number, pairs: number[], oll: number, pll: number, ollSkip = false) => [
	{ step_name: 'cross', step_index: 0, total_time: cross, turn_count: 6 },
	...pairs.map((t, i) => ({ step_name: `f2l_${i + 1}`, parent_name: 'f2l', step_index: i + 1, total_time: t, turn_count: 7 })),
	{ step_name: 'oll', step_index: 5, total_time: oll, skipped: ollSkip, turn_count: ollSkip ? 0 : 10 },
	{ step_name: 'pll', step_index: 6, total_time: pll, turn_count: 23 },
];

describe('sharedCubeId', () => {
	it('names the cube only when every solve has the same one', () => {
		expect(sharedCubeId([{ cube_id: 'a' }, { cube_id: 'a' }])).toBe('a');
		expect(sharedCubeId([{ cube_id: 'a' }, { cube_id: 'b' }])).toBeNull();
		expect(sharedCubeId([{ cube_id: 'a' }, {}])).toBeNull();
		expect(sharedCubeId([{}])).toBeNull();
	});
});

describe('smartStats', () => {
	const smart = (turns: number, raw: number, extra = {}) => ({ is_smart_cube: true, smart_turn_count: turns, raw_time: raw, ...extra });

	it('weighs moves over time across the smart solves', () => {
		const out = smartStats([smart(50, 10), smart(60, 10)]);
		expect(out).toEqual({ turns: 55, tps: 5.5, smartCount: 2, total: 2 });
	});

	it('counts only finished smart solves when an average mixes them', () => {
		const out = smartStats([smart(50, 10), { raw_time: 9 }, smart(40, 8, { dnf: true }), { is_smart_cube: true, raw_time: 9 }, smart(45, 9)]);
		expect(out).toMatchObject({ turns: 48, smartCount: 2, total: 5 });
		expect(out.tps).toBeCloseTo(95 / 19);
	});

	it('falls back to the steps when the count is missing', () => {
		const steps = [
			{ step_name: 'cross', turn_count: 7 },
			{ step_name: 'f2l', turn_count: 99 },
			{ step_name: 'f2l_1', parent_name: 'f2l', turn_count: 8 },
			{ step_name: 'f2l_2', parent_name: 'f2l', turn_count: 9 },
			{ step_name: 'pll', turn_count: 12 },
		];
		expect(solveTurns({ smart_turn_count: null, solve_method_steps: steps })).toBe(36);
		expect(solveTurns({ smart_turn_count: 50, solve_method_steps: steps })).toBe(50);
		expect(smartStats([{ is_smart_cube: true, raw_time: 9, solve_method_steps: steps }])).toMatchObject({ turns: 36, tps: 4 });
	});

	it('is null for plain solves', () => {
		expect(smartStats([{ raw_time: 10 }, { raw_time: 11 }])).toBeNull();
	});
});

describe('solvePhases', () => {
	it('sums the F2L pairs and keeps solve order', () => {
		const phases = solvePhases(cfop(1.5, [1, 1.2, 0.8, 1], 1.1, 1.4));
		expect(phases.map((p) => p.key)).toEqual(['cross', 'f2l', 'oll', 'pll']);
		expect(phases[1].time).toBeCloseTo(4);
		expect(phases.map((p) => p.turns)).toEqual([6, 28, 10, 23]);
		expect(phases[3].step?.step_name).toBe('pll');
		expect(phases[1].step).toBeUndefined();
	});

	it('marks a skipped phase with no time', () => {
		const phases = solvePhases(cfop(1.5, [1, 1, 1, 1], 0, 1.4, true));
		expect(phases[2]).toMatchObject({ key: 'oll', time: 0, skipped: true, turns: 0 });
	});

	it('is empty without a breakdown', () => {
		expect(solvePhases(null)).toEqual([]);
		expect(solvePhases([{ step_name: 'full', total_time: 9 }, { step_name: 'cross', total_time: 2 }])).toEqual([]);
	});
});

describe('averagePhases', () => {
	it('averages the solves that share the most common method', () => {
		const roux = [
			{ step_name: 'fb', step_index: 0, total_time: 3 },
			{ step_name: 'sb', step_index: 1, total_time: 3 },
		];
		const out = averagePhases([
			{ is_smart_cube: true, solve_method_steps: cfop(2, [1, 1, 1, 1], 1, 2) },
			{ is_smart_cube: true, solve_method_steps: cfop(1, [1, 1, 1, 1], 2, 1) },
			{ is_smart_cube: true, solve_method_steps: roux },
			{ raw_time: 10 },
		]);
		expect(out.count).toBe(2);
		expect(out.phases.map((p) => p.turns)).toEqual([6, 28, 10, 23]);
		expect(out.phases.map((p) => [p.key, p.time])).toEqual([
			['cross', 1.5],
			['f2l', 4],
			['oll', 1.5],
			['pll', 1.5],
		]);
	});

	it('is null when no solve has a breakdown', () => {
		expect(averagePhases([{ raw_time: 10 }])).toBeNull();
	});
});

it('gives short phase names', () => {
	expect(phaseLabel('lse')).toBe('LSE');
	expect(phaseLabel('xcross')).toBe('XCROSS');
});
