// An older solve keeps only a short step summary on the device (step_rows.ts). Every reader
// that averages over the history must come out the same from it as from the full rows.

import Cube from 'cubejs';
import { serializeSmartTurnsCompact } from '../../../../../shared/smart_cube/parse_turns';
import { stepRowsForStoredSolve } from '../../../../../shared/util/solve/solve_steps';
import { encodeStepSummary } from '../../../../../shared/util/solve/step_summary';

let mockSolves: any[] = [];
jest.mock('../../query', () => ({ fetchSolves: () => mockSolves }));

import { getAveragePhaseSplits } from '../phase_splits';
import { getSmartCubeAvgTimes } from '../smart_cube_avg_times';
import { solveStepRows } from '../step_rows';
import {
	getRecognitionExecution,
	getSolveStepsWithoutParents,
	getStepTimeBars,
} from '../../../../components/solve_info/util/solution';
import { averagePhases, solvePhases, solveTurns } from '../../../../lib/pb_share/solve_data';

const mv = (a: string) => a.trim().split(/\s+/).filter(Boolean);
const inv = (a: string) =>
	mv(a).reverse().map((m) => (m.endsWith("'") ? m.slice(0, -1) : m.endsWith('2') ? m : m + "'")).join(' ');
const PHASES = [
	"F R U' D2 L", "R U R'", "L' U' L", "R' U' R", "L U L'",
	"R U R' U R U2 R'", "R U R' U' R' F R2 U' R' U' R U R' F'",
];

/** A stored smart solve with its engine rows; `pause` and `gap` vary the timings per solve. */
function fullSolve(id: string, pause: number, gap: number) {
	const scramble = inv(PHASES.join(' '));
	const cube = new Cube();
	for (const m of mv(scramble)) cube.move(m);
	const turns: { turn: string; completedAt: number }[] = [];
	let t = 0;
	for (const phase of PHASES) {
		t += pause;
		for (const m of mv(phase)) {
			cube.move(m);
			turns.push({ turn: m, completedAt: t });
			t += gap;
		}
	}
	const smart_turns = serializeSmartTurnsCompact(turns, 0);
	const rows = stepRowsForStoredSolve({ id, scramble, dnf: false, is_smart_cube: true, smart_turns }, 'cfop');
	expect(rows).not.toBeNull();
	return {
		id,
		time: t / 1000,
		raw_time: t / 1000,
		dnf: false,
		is_smart_cube: true,
		inspection_time: 3,
		smart_turn_count: null,
		solve_method_steps: rows,
	} as any;
}

/** The same solve as the device keeps it once it is no longer recent: no rows, no moves. */
function light(solve: any) {
	const { solve_method_steps, ...rest } = solve;
	return { ...rest, step_summary: encodeStepSummary(solve_method_steps) };
}

const FULL = [fullSolve('a', 700, 150), fullSolve('b', 950, 210), fullSolve('c', 520, 130)];
const LIGHT = FULL.map(light);

function closeTo(a: any, b: any) {
	if (typeof a === 'number') return expect(a).toBeCloseTo(b, 2);
	if (Array.isArray(a)) {
		expect(a.length).toBe(b.length);
		return a.forEach((x, i) => closeTo(x, b[i]));
	}
	if (a && typeof a === 'object') {
		expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
		return Object.keys(a).forEach((k) => closeTo(a[k], b[k]));
	}
	expect(a).toEqual(b);
}

describe('stats from the step summary', () => {
	it('phase averages are the same', () => {
		mockSolves = FULL;
		const full = getAveragePhaseSplits({});
		mockSolves = LIGHT;
		const fromSummary = getAveragePhaseSplits({});
		expect(full.totalSampleCount).toBe(3);
		closeTo(fromSummary, full);
	});

	it('recognition, execution and inspection averages are the same', () => {
		mockSolves = FULL;
		const full = getSmartCubeAvgTimes({});
		mockSolves = LIGHT;
		const fromSummary = getSmartCubeAvgTimes({});
		expect(full.methodStepsSampleCount).toBe(3);
		closeTo(fromSummary, full);
	});

	it('the session steps table and the solve card read the same steps', () => {
		for (let i = 0; i < FULL.length; i++) {
			const pick = (s: any) =>
				getSolveStepsWithoutParents(s).map((x: any) => [x.step_name, x.total_time, x.recognition_time, x.turn_count]);
			closeTo(pick(LIGHT[i]), pick(FULL[i]));
			closeTo(getRecognitionExecution(LIGHT[i]), getRecognitionExecution(FULL[i]));
			closeTo(getStepTimeBars(LIGHT[i]), getStepTimeBars(FULL[i]));
		}
	});

	it('the PB card reads the same phases, moves and average', () => {
		const strip = (phases: any[]) => phases.map(({ step, ...rest }) => rest);
		closeTo(strip(solvePhases(solveStepRows(LIGHT[0]))), strip(solvePhases(solveStepRows(FULL[0]))));
		expect(solveTurns(LIGHT[1])).toBe(solveTurns(FULL[1]));
		closeTo(averagePhases(LIGHT), averagePhases(FULL));
	});

	it('prefers the full rows while the device still has them', () => {
		const both = { ...FULL[0], step_summary: '1|cfop|cross,1,0,1' };
		expect(solveStepRows(both)).toBe(FULL[0].solve_method_steps);
		expect(solveStepRows({ solve_method_steps: [], step_summary: LIGHT[0].step_summary }).length).toBe(8);
	});

	it('a solve with neither reads as no steps', () => {
		expect(solveStepRows({})).toEqual([]);
		expect(solveStepRows(null)).toEqual([]);
		mockSolves = [{ id: 'x', time: 9, dnf: false, is_smart_cube: true }];
		expect(getAveragePhaseSplits({}).totalSampleCount).toBe(0);
	});
});
