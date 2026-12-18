/**
 * Older solves go down to their light row on the device, and nothing the server does not hold
 * is ever dropped (db/solves/trim_heavy.ts).
 */
import Loki from 'lokijs';
import { trimHeavyFields } from '../solves/trim_heavy';
import { solveStepRows } from '../solves/stats/step_rows';

const STEPS = [
	{step_name: 'cross', step_index: 0, total_time: 1.2, recognition_time: 0, turn_count: 6, skipped: false},
	{step_name: 'f2l', step_index: 1, total_time: 6.1, recognition_time: 0.4, turn_count: 30, skipped: false},
	{step_name: 'oll', step_index: 2, total_time: 2.0, recognition_time: 0.5, turn_count: 9, skipped: false, case_set: 'oll', case_key: '333_oll_27'},
	{step_name: 'pll', step_index: 3, total_time: 3.0, recognition_time: 0.6, turn_count: 12, skipped: false, case_set: 'pll', case_key: '333_pll_19'},
];

function collection(n: number, extra: (i: number) => object = () => ({})) {
	const col = new Loki('t.db').addCollection<any>('solves', {unique: ['id'], indices: ['started_at']});
	for (let i = 0; i < n; i++) {
		col.insert({
			id: `s${i}`,
			started_at: 1000 + i, // s{n-1} is the newest
			is_smart_cube: true,
			solve_method_steps: STEPS.map((s) => ({...s})),
			smart_turns: 'R U R\' U\'',
			smart_rotations: 'y',
			...extra(i),
		});
	}
	return col;
}

const ALL = (n: number) => new Set(Array.from({length: n}, (_, i) => `s${i}`));

describe('trimHeavyFields', () => {
	it('keeps the newest solves whole and brings the rest down to the summary', () => {
		const col = collection(10);
		const before = solveStepRows(col.findOne({id: 's0'}));
		const changed = trimHeavyFields(col, {onServer: ALL(10), pending: new Set(), movesOnServer: () => true, keepNewest: 3});
		expect(changed).toBe(7);

		for (const id of ['s7', 's8', 's9']) {
			const s = col.findOne({id});
			expect(s.solve_method_steps).toHaveLength(4);
			expect(s.smart_turns).toBeTruthy();
		}
		const old = col.findOne({id: 's0'});
		expect(old.solve_method_steps).toBeUndefined();
		expect(old.smart_turns).toBeUndefined();
		expect(old.smart_rotations).toBeUndefined();
		expect(old.step_summary).toBeTruthy();

		// What the readers see is the same breakdown.
		const after = solveStepRows<any>(old);
		expect(after.map((r) => [r.step_name, r.total_time, r.turn_count, r.case_key])).toEqual(
			(before as any[]).map((r) => [r.step_name, Math.round(r.total_time * 1000) / 1000, r.turn_count, r.case_key ?? null])
		);
	});

	it('never trims a solve the server does not hold or one with a queued create or update', () => {
		const col = collection(10);
		const onServer = ALL(10);
		onServer.delete('s1');
		trimHeavyFields(col, {onServer, pending: new Set(['s2']), movesOnServer: () => true, keepNewest: 3});
		for (const id of ['s1', 's2']) {
			expect(col.findOne({id}).solve_method_steps).toHaveLength(4);
			expect(col.findOne({id}).smart_turns).toBeTruthy();
		}
		expect(col.findOne({id: 's3'}).solve_method_steps).toBeUndefined();
	});

	it('keeps the moves where the server has none, and still shortens the steps', () => {
		const col = collection(10, (i) => (i === 0 ? {is_virtual_cube: true, is_smart_cube: false} : {}));
		trimHeavyFields(col, {
			onServer: ALL(10),
			pending: new Set(),
			movesOnServer: (s) => !!s.is_virtual_cube, // a Basic account: only the virtual cube's moves are on the server
			keepNewest: 3,
		});
		expect(col.findOne({id: 's0'}).smart_turns).toBeUndefined();
		const smart = col.findOne({id: 's1'});
		expect(smart.smart_turns).toBeTruthy();
		expect(smart.solve_method_steps).toBeUndefined();
		expect(smart.step_summary).toBeTruthy();
	});

	it('does nothing to a history no longer than what is kept whole', () => {
		const col = collection(3);
		expect(trimHeavyFields(col, {onServer: ALL(3), pending: new Set(), movesOnServer: () => true, keepNewest: 3})).toBe(0);
	});
});
