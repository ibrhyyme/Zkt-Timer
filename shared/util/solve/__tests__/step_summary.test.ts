/**
 * The light step summary a device row keeps in place of its step rows (solve-sync skill,
 * "Planned permanent change"). It must give every reader the numbers the full rows gave.
 */

import Cube from 'cubejs';
import { serializeSmartTurnsCompact } from '../../../smart_cube/parse_turns';
import { stepRowsForStoredSolve } from '../solve_steps';
import { decodeStepSummary, encodeStepSummary } from '../step_summary';

const mv = (a: string) => a.trim().split(/\s+/).filter(Boolean);
const inv = (a: string) =>
	mv(a).reverse().map((m) => (m.endsWith("'") ? m.slice(0, -1) : m.endsWith('2') ? m : m + "'")).join(' ');

const CFOP_SOLVE = [
	"F R U' D2 L", "R U R'", "L' U' L", "R' U' R", "L U L'",
	"R U R' U R U2 R'", "R U R' U' R' F R2 U' R' U' R U R' F'",
];

function storedRows() {
	const scramble = inv(CFOP_SOLVE.join(' '));
	const cube = new Cube();
	for (const m of mv(scramble)) cube.move(m);
	const turns: { turn: string; completedAt: number }[] = [];
	let t = 0;
	for (const phase of CFOP_SOLVE) {
		t += 937;
		for (const m of mv(phase)) {
			cube.move(m);
			turns.push({ turn: m, completedAt: t });
			t += 213;
		}
	}
	const rows = stepRowsForStoredSolve(
		{ id: 's1', scramble, dnf: false, is_smart_cube: true, smart_turns: serializeSmartTurnsCompact(turns, 0) },
		'cfop'
	);
	expect(rows).not.toBeNull();
	return rows!;
}

describe('step summary', () => {
	it('gives back every number the readers use, from real engine rows', () => {
		const rows = storedRows();
		const decoded = decodeStepSummary(encodeStepSummary(rows));

		expect(decoded.map((r) => r.step_name)).toEqual(rows.map((r) => r.step_name));
		decoded.forEach((d, i) => {
			const r = rows[i];
			expect(d.parent_name).toBe(r.parent_name);
			expect(d.method_name).toBe('cfop');
			expect(d.turn_count).toBe(r.turn_count);
			expect(d.skipped).toBe(r.skipped);
			expect(d.total_time).toBeCloseTo(r.total_time, 3);
			expect(d.recognition_time).toBeCloseTo(r.recognition_time, 3);
			expect(d.tps).toBeCloseTo(r.tps, 1);
			expect(d.case_key).toBe(r.case_key);
			expect(d.case_set).toBe(r.case_set);
			expect(d.oll_case_key).toBe(r.oll_case_key);
			expect(d.pll_case_key).toBe(r.pll_case_key);
		});
	});

	it('is a small fraction of the rows it stands for', () => {
		const rows = storedRows();
		// What a synced row carries today (MicroSolveFragment's step fields, no moves).
		const synced = rows.map(({ id, solve_id, turns, method_name, ...light }) => ({ ...light, __typename: 'SolveMethodStep' }));
		const summary = encodeStepSummary(rows)!;
		expect(summary.length).toBeLessThan(260);
		expect(summary.length * 6).toBeLessThan(JSON.stringify(synced).length);
	});

	it('keeps a legacy row that has only oll_case_key / pll_case_key', () => {
		const [oll, pll] = decodeStepSummary(
			encodeStepSummary([
				{ step_name: 'oll', step_index: 0, total_time: 1.5, recognition_time: 0.4, turn_count: 10, oll_case_key: '333_oll_23' },
				{ step_name: 'pll', step_index: 1, total_time: 0, turn_count: 0, skipped: true, pll_case_key: 'Jb' },
			])
		);
		expect(oll.oll_case_key).toBe('333_oll_23');
		expect(oll.case_set).toBe('oll');
		expect(pll.pll_case_key).toBe('Jb');
		expect(pll.skipped).toBe(true);
		expect(oll.method_name).toBeNull();
	});

	it('orders by step_index and drops what it cannot carry', () => {
		const decoded = decodeStepSummary(
			encodeStepSummary([
				{ step_name: 'pll', step_index: 2, total_time: 1 },
				{ step_name: 'cross', step_index: 0, total_time: 2 },
				{ step_name: 'bad|name', step_index: 1, total_time: 3 },
				{ step_name: 'oll', step_index: 1, total_time: 1, case_set: 'oll', case_key: 'a,b' },
			])
		);
		expect(decoded.map((d) => d.step_name)).toEqual(['cross', 'oll', 'pll']);
		expect(decoded[1].case_key).toBeNull();
	});

	it('reads nothing from an empty, foreign or future summary', () => {
		expect(encodeStepSummary([])).toBeNull();
		expect(encodeStepSummary(null)).toBeNull();
		expect(decodeStepSummary(null)).toEqual([]);
		expect(decodeStepSummary('')).toEqual([]);
		expect(decodeStepSummary('2|cfop|cross,1,0,1')).toEqual([]);
		expect(decodeStepSummary('garbage')).toEqual([]);
	});
});
