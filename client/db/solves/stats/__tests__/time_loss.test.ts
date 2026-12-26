/** Which solves a solve is measured against (stats/time_loss.ts), on a real LokiJS collection. */

import Loki from 'lokijs';

const mockSolves = new Loki('time_loss.test.db').addCollection<any>('solves', { unique: ['id'], indices: ['cube_type', 'session_id'] });
jest.mock('../../init', () => ({ getSolveDb: () => mockSolves }));
jest.mock('../../../../util/cubes/util', () => ({ getCubeTypeInfoById: jest.fn() }));

import { getSolveLosses, solveMoves, startLossSummary } from '../time_loss';

const summary = (f2l_3: number, method = 'cfop') =>
	`1|${method}|cross,1600,0,8|f2l,7000,0,28|f2l_1>f2l,2000,600,7|f2l_2>f2l,1800,400,7|f2l_3>f2l,${f2l_3},300,7|f2l_4>f2l,1500,300,7|oll,1800,400,9,,oll,o1|pll,2400,500,12,,pll,p1`;

let clock = 0;
function add(fields: Record<string, unknown> = {}) {
	clock += 1000;
	return mockSolves.insert({
		id: `s${clock}`,
		session_id: 'a',
		cube_type: 'wca',
		scramble_subset: '333',
		from_timer: true,
		is_smart_cube: true,
		dnf: false,
		time: 13,
		ended_at: clock,
		step_summary: summary(1700),
		...fields,
	});
}
const times = (n: number, fields: Record<string, unknown> = {}) => Array.from({ length: n }, () => add(fields));

beforeEach(() => {
	mockSolves.clear();
	clock = 0;
});

/** Solves that ended at the same moment (an import) come after none of each other. */
it('counts no solve towards the normal of one that ended with it, on the card or in the stats', () => {
	times(9);
	const together = [1700, 3200, 3200].map((f2l_3) => add({ step_summary: summary(f2l_3), ended_at: 50000 }));
	for (const solve of together) expect(getSolveLosses(solve, true)).toEqual([]);
	expect(startLossSummary({ cube_type: 'wca', scramble_subset: '333' })().steps).toEqual([]);
});

describe('one solve', () => {
	it('is measured against the solves before it, across sessions', () => {
		times(12, { session_id: 'b' });
		const slow = add({ step_summary: summary(3200) });
		expect(getSolveLosses(slow, true)).toEqual([expect.objectContaining({ step: 'f2l_3', lossMs: 1500 })]);
	});

	it('keeps its verdict whatever comes later', () => {
		times(12);
		const slow = add({ step_summary: summary(3200) });
		const then = getSolveLosses(slow, true);
		times(60, { step_summary: summary(3200) });
		expect(getSolveLosses(slow, true)).toEqual(then);
	});

	it('leaves out DNFs, other events, keyboard solves and other methods', () => {
		times(9);
		times(5, { dnf: true });
		times(5, { scramble_subset: '333oh' });
		times(5, { is_smart_cube: false, step_summary: null });
		times(5, { step_summary: summary(1700, 'cfop2') });
		expect(getSolveLosses(add({ step_summary: summary(3200) }), true)).toEqual([]);
	});

	it("is not held against the viewer's own history when it is someone else's, nor as a DNF", () => {
		times(12);
		const slow = add({ step_summary: summary(3200) });
		expect(getSolveLosses(slow, false)).toEqual([]);
		expect(getSolveLosses({ ...slow, dnf: true }, true)).toEqual([]);
	});

	it('gets no verdict when a move is missing from its record', () => {
		times(12);
		const slow = { scramble: "R U R'", step_summary: summary(3200) };
		expect(getSolveLosses(add({ ...slow, smart_turns: "R@1000 R'@1400" }), true)).toEqual([]);
		// Moves that do solve it, but do not line up with the steps: read as if they were not here.
		expect(getSolveLosses(add({ ...slow, smart_turns: "R@1000 U'@1200 R'@90000" }), true)).toHaveLength(1);
	});

	it('without a subset is not measured against the drills of one', () => {
		const whole = { cube_type: '333cfop', scramble_subset: null };
		times(12, whole);
		times(30, { cube_type: '333cfop', scramble_subset: 'oll', step_summary: summary(400) });
		expect(getSolveLosses(add(whole), true)).toEqual([]);
		expect(getSolveLosses(add({ ...whole, step_summary: summary(3200) }), true)).toEqual([expect.objectContaining({ lossMs: 1500 })]);
	});

	it('holds a new case against the whole step once it takes twice as long', () => {
		times(12);
		const y = summary(1700).replace('pll,2400,500,12,,pll,p1', 'pll,6000,500,12,,pll,p2');
		expect(getSolveLosses(add({ step_summary: y }), true)).toEqual([expect.objectContaining({ step: 'pll', against: 'general', lossMs: 3600 })]);
	});
});

describe("a solve's moves", () => {
	const row = (step_name: string, step_index: number, total_time: number) => ({ step_name, step_index, total_time, turn_count: 1, method_name: 'cfop' });
	const solve = (id: string, solve_method_steps: unknown[]) =>
		({ id, scramble: "F U' R'", smart_turns: "R@1000 U@1400 F'@2000", solve_method_steps }) as any;

	it('are read again once the steps change under the same moves', () => {
		// The rows first come cut short, then in full, then with one step less.
		expect(solveMoves(solve('m', [row('cross', 0, 0)]))).toBeNull();
		expect(solveMoves(solve('m', [row('cross', 0, 0), row('oll', 5, 0.4), row('pll', 6, 0.6)]))?.stepEnds).toEqual([1, 2, 3]);
		expect(solveMoves(solve('m', [row('cross', 0, 0.4), row('pll', 6, 0.6)]))?.stepEnds).toEqual([2, 3]);
	});

	it('are not worked out twice for the same steps', () => {
		const rows = () => [row('cross', 0, 0.4), row('pll', 6, 0.6)];
		expect(solveMoves(solve('same', rows()))).toBe(solveMoves(solve('same', rows())));
	});
});

describe('a range', () => {
	const bucket = { from_timer: true, cube_type: 'wca', scramble_subset: '333' } as any;

	it('takes the last N of the filter and measures them against everything before', () => {
		times(20);
		times(4, { step_summary: summary(3200) });
		times(2);
		expect(startLossSummary(bucket, 4)()).toMatchObject({ measured: 4, averageMs: 750, steps: [{ step: 'f2l_3', solves: 2, lossMs: 3000 }] });
		expect(startLossSummary(bucket, 12)().steps).toEqual([{ step: 'f2l_3', solves: 4, lossMs: 6000, cause: null }]);
	});

	it('a season filter narrows the range, not the history', () => {
		times(20, { session_id: 'old' });
		times(3, { session_id: 'new', step_summary: summary(3200) });
		expect(startLossSummary({ ...bucket, session_id: 'new' })()).toMatchObject({ measured: 3, steps: [{ step: 'f2l_3', solves: 3 }] });
	});

	it('is empty without solves', () => {
		expect(startLossSummary(bucket, 50)()).toMatchObject({ measured: 0, steps: [] });
	});
});
