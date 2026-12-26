/**
 * Where a solve lost time (time_loss.ts). What is pinned here is mostly when to stay silent:
 * too little history, steps whose time is not their own, moves that prove nothing.
 */

import { startStateFromScramble } from '../start_state';
import { stepRowsForStoredSolve } from '../solve_steps';
import { decodeStepSummary, encodeStepSummary } from '../step_summary';
import {
	CASE_MIN,
	LossStepRow,
	LossTally,
	measuredSteps,
	RangeSolve,
	SolveMoves,
	solveLosses,
	StepHistory,
	stepEndsFromTimes,
	undoneSpans,
} from '../time_loss';

const mv = (a: string) => a.trim().split(/\s+/).filter(Boolean);
const invert = (a: string) =>
	mv(a).reverse().map((m) => (m.endsWith("'") ? m.slice(0, -1) : m.endsWith('2') ? m : m + "'")).join(' ');

type Times = Partial<Record<string, [total: number, recognition: number]>>;
const NORMAL: Record<string, [number, number]> = {
	cross: [1.6, 0], f2l_1: [2, 0.6], f2l_2: [1.8, 0.4], f2l_3: [1.7, 0.3], f2l_4: [1.5, 0.3], oll: [1.8, 0.4], pll: [2.4, 0.5],
};

/** A CFOP solve's rows; `times` replaces a step's [total, recognition] seconds, [0, 0] skips it. */
function rows(times: Times = {}, cases: { oll?: string; pll?: string } = {}): LossStepRow[] {
	const out: LossStepRow[] = [{ step_name: 'f2l', step_index: 1, total_time: 7, recognition_time: 0, turn_count: 28, method_name: 'cfop' }];
	Object.keys(NORMAL).forEach((step, i) => {
		const [total_time, recognition_time] = times[step] || NORMAL[step];
		const caseKey = step === 'oll' ? cases.oll || 'oll_21' : step === 'pll' ? cases.pll || 'pll_t' : null;
		out.push({
			step_name: step,
			parent_name: step.startsWith('f2l') ? 'f2l' : null,
			method_name: 'cfop',
			step_index: i === 0 ? 0 : i + 1,
			total_time,
			recognition_time,
			turn_count: total_time ? 8 : 0,
			skipped: !total_time,
			case_set: total_time && caseKey ? step : null,
			case_key: total_time ? caseKey : null,
		});
	});
	return out;
}

function historyOf(count: number, solve: (i: number) => LossStepRow[] = () => rows()): StepHistory {
	const history = new StepHistory();
	for (let i = 0; i < count; i++) history.add(measuredSteps(solve(i)));
	return history;
}

const losses = (r: LossStepRow[], history: StepHistory | null, moves: SolveMoves | null = null) =>
	solveLosses(measuredSteps(r), history, moves);

/** The whole of a solve's moves as one step, `gap` ms apart. */
function spansOf(solution: string, { gap = 100, scramble = invert(solution), ends }: { gap?: number; scramble?: string; ends?: number[] } = {}) {
	const turns = mv(solution).map((turn, i) => ({ turn, completedAt: 1000 + i * gap }));
	return undoneSpans(turns, ends || [turns.length], startStateFromScramble(scramble));
}

describe('a step against the usual one', () => {
	it('says nothing about a usual solve', () => {
		expect(losses(rows(), historyOf(30))).toEqual([]);
	});

	it('names the step, the time past normal and the wait', () => {
		expect(losses(rows({ f2l_3: [2.9, 1.5] }), historyOf(30))).toEqual([
			expect.objectContaining({ step: 'f2l_3', lossMs: 1200, cause: 'waited', actualMs: 1500, normalMs: 300, against: 'same', usualMs: 1700 }),
		]);
	});

	it('names the step time when the wait does not explain it, largest loss first', () => {
		const found = losses(rows({ f2l_2: [2.8, 0.5], cross: [3.6, 0] }), historyOf(30));
		expect(found.map((l) => [l.step, l.lossMs, l.cause, l.actualMs, l.normalMs])).toEqual([
			['cross', 2000, 'slow', 3600, 1600],
			['f2l_2', 1000, 'slow', 2800, 1800],
		]);
	});

	it('needs ten earlier solves', () => {
		expect(losses(rows({ f2l_3: [6, 0.3] }), historyOf(9))).toEqual([]);
		expect(losses(rows({ f2l_3: [6, 0.3] }), historyOf(10))).toHaveLength(1);
	});

	it('gives an uneven solver more room', () => {
		const uneven = historyOf(30, (i) => rows({ f2l_1: [1.2 + (i % 5) * 0.4, 0.6] }));
		// Median 2.0 and spread 0.4: 1 s of room.
		expect(losses(rows({ f2l_1: [2.9, 0.6] }), uneven)).toEqual([]);
		expect(losses(rows({ f2l_1: [3.1, 0.6] }), uneven)).toHaveLength(1);
	});

	it('forgets what is older than the last fifty', () => {
		const history = historyOf(60, (i) => rows({ f2l_1: [i < 10 ? 9 : 2, 0.6] }));
		expect(history.normalOf('cfop:f2l_1')).toMatchObject({ totalMs: 2000, count: 50 });
	});

	it('reads the same from the light summary', () => {
		const slow = rows({ f2l_4: [3.2, 0.3], oll: [3.9, 2.2] });
		const light = decodeStepSummary(encodeStepSummary(slow as any));
		expect(losses(light, historyOf(30))).toEqual(losses(slow, historyOf(30)));
	});
});

describe('last layer', () => {
	it('is compared with the same case, not with the step as a whole', () => {
		const slow = rows({ pll: [4.4, 0.5] }, { pll: 'pll_n' });
		expect(losses(slow, historyOf(50))).toEqual([]);

		const known = historyOf(50);
		for (let i = 0; i < CASE_MIN; i++) known.add(measuredSteps(rows({}, { pll: 'pll_n' })));
		expect(losses(slow, known)).toEqual([expect.objectContaining({ step: 'pll', caseKey: 'pll_n', lossMs: 2000 })]);
	});

	it('holds a case it has no normal for against all of them, from twice as long on', () => {
		const pll = (seconds: number) => rows({ pll: [seconds, 0.5] }, { pll: 'pll_n' });
		expect(losses(pll(4.7), historyOf(10))).toEqual([]);
		expect(losses(pll(12), historyOf(9))).toEqual([]);
		expect(losses(pll(12), historyOf(10))).toEqual([
			expect.objectContaining({ step: 'pll', lossMs: 9600, cause: 'slow', actualMs: 12000, normalMs: 2400, against: 'general', usualMs: 2400 }),
		]);
		expect(losses(rows({ pll: [12, 9] }, { pll: 'pll_n' }), historyOf(10))).toEqual([
			expect.objectContaining({ cause: 'waited', actualMs: 9000, normalMs: 500, against: 'general', usualMs: 2400 }),
		]);
	});

	it('prefers the normal of the case itself', () => {
		const known = historyOf(20);
		for (let i = 0; i < CASE_MIN; i++) known.add(measuredSteps(rows({ pll: [5, 0.5] }, { pll: 'pll_n' })));
		expect(losses(rows({ pll: [5.2, 0.5] }, { pll: 'pll_n' }), known)).toEqual([]);
	});

	it('leaves out an OLL whose PLL was skipped', () => {
		const skipped = measuredSteps(rows({ oll: [4.7, 0.4], pll: [0, 0] })).filter((s) => ['oll', 'pll'].includes(s.step));
		expect(skipped.map((s) => [s.key, s.generalKey])).toEqual([[null, null], [null, null]]);
	});

	it('has no normal of its own for a case it does not know', () => {
		const unknown = rows().map((r) => ({ ...r, case_key: null, case_set: null }));
		expect(measuredSteps(unknown).find((s) => s.step === 'oll')).toMatchObject({ key: null, generalKey: 'cfop:oll' });
	});
});

describe('steps whose time is not their own', () => {
	it('leaves out a cross that brought a pair along', () => {
		const xcross = measuredSteps(rows({ cross: [5, 0], f2l_1: [0, 0] }));
		expect(xcross.slice(0, 3).map((s) => s.key)).toEqual([null, null, 'cfop:f2l_2']);
	});

	it('leaves out both neighbours of a boundary inside one packet', () => {
		const shared = measuredSteps(rows({ f2l_3: [3, 0] }));
		expect(shared.map((s) => !!s.key)).toEqual([true, true, false, false, true, true, true]);
	});

	it('keeps Roux and CFOP apart', () => {
		const roux = [
			{ step_name: 'fb', step_index: 0, method_name: 'roux', total_time: 3, recognition_time: 0, turn_count: 9 },
			{ step_name: 'sb', step_index: 1, method_name: 'roux', total_time: 4, recognition_time: 0.3, turn_count: 14 },
			{ step_name: 'cmll', step_index: 2, method_name: 'roux', total_time: 2, recognition_time: 0.5, turn_count: 9, case_set: 'cmll', case_key: 'H-1' },
			{ step_name: 'lse', step_index: 3, method_name: 'roux', total_time: 4, recognition_time: 0.3, turn_count: 14 },
		];
		expect(measuredSteps(roux).map((s) => s.key)).toEqual(['roux:fb', 'roux:sb', 'roux:cmll:H-1', 'roux:lse']);
	});
});

describe('moves that went nowhere', () => {
	const shape = (spans: ReturnType<typeof spansOf>) => spans?.map((step) => step.map((s) => [s.from, s.to, s.moves]));

	it('takes a backed-out start as one run, not as its nested parts', () => {
		expect(shape(spansOf("L D L' L D' L' R U R'"))).toEqual([[[0, 5, 6]]]);
	});

	it('keeps small ones inside a bigger one in the same run', () => {
		expect(shape(spansOf("D L L' B B' D' R"))).toEqual([[[0, 5, 6]]]);
	});

	it('keeps two mistakes in a row apart', () => {
		expect(shape(spansOf("F R R' F' U L L' U' R"))).toEqual([[[0, 3, 4], [4, 7, 4]]]);
	});

	it('leaves the turn standing that was done, taken back and done again', () => {
		expect(shape(spansOf("F R R' R U"))).toEqual([[[1, 2, 2]]]);
		expect(shape(spansOf("R U F F' U' R' R U F"))).toEqual([[[0, 5, 6]]]);
	});

	it('counts a half turn as one move and a change of direction as a new one', () => {
		expect(shape(spansOf("R R U U' R' R' F"))).toEqual([[[0, 5, 4]]]);
		expect(shape(spansOf("U U U U F"))).toEqual([[[0, 3, 2]]]);
	});

	it('counts the thinking before the wrong start', () => {
		const turns = [['R', 1000], ['U', 2500], ['F', 2700], ["F'", 3000], ["U'", 3100], ['D', 3600]].map(
			([turn, completedAt]) => ({ turn: turn as string, completedAt: completedAt as number })
		);
		const spans = undoneSpans(turns, [6], startStateFromScramble(invert('R D')));
		expect(spans![0]).toEqual([expect.objectContaining({ from: 1, to: 4, ms: 2100 })]);
	});

	it('does not join moves across a step boundary', () => {
		expect(shape(spansOf("R U F F' U' R' D", { ends: [3, 7] }))).toEqual([[], []]);
	});

	it('is silent when a move was lost: the rest can look like it cancels', () => {
		expect(spansOf("R R' D", { scramble: invert("R U R' D") })).toBeNull();
	});

	it('finds nothing in a clean algorithm', () => {
		expect(shape(spansOf("R U R' U' R' F R2 U' R' U' R U R' F'"))).toEqual([[]]);
	});
});

describe('why a step took longer', () => {
	const scrambleOf = (solution: string) => startStateFromScramble(invert(solution));
	/** A one-step solve: the step's rows and moves from [turn, ms] pairs. */
	function oneStep(pairs: [string, number][]): { r: LossStepRow[]; moves: SolveMoves } {
		const turns = pairs.map(([turn, completedAt]) => ({ turn, completedAt }));
		const total = turns[turns.length - 1].completedAt - turns[0].completedAt;
		return {
			r: [{ step_name: 'cross', step_index: 0, method_name: 'cfop', total_time: total / 1000, recognition_time: 0, turn_count: turns.length }],
			moves: { turns, stepEnds: [turns.length], undone: undoneSpans(turns, [turns.length], scrambleOf(pairs.map((p) => p[0]).join(' '))) },
		};
	}
	const crossOf = (seconds: number) => historyOf(20, () => rows({ cross: [seconds, 0] }));

	it('undone moves explain it: one line, not two', () => {
		const { r, moves } = oneStep([['F', 0], ['L', 300], ['D', 600], ["L'", 900], ['L', 1200], ["D'", 1500], ["L'", 1800], ['R', 2000], ['U', 2200]]);
		expect(losses(r, crossOf(0.6), moves)).toEqual([
			expect.objectContaining({ cause: 'undone', moves: 6, actualMs: 1800, lossMs: 1600, against: 'same' }),
		]);
	});

	it('a stop in the middle, a turn there and back included', () => {
		const { r, moves } = oneStep([['F', 0], ['D', 700], ["D'", 1300], ['R', 1900], ['U', 2100]]);
		expect(losses(r, crossOf(0.6), moves)).toEqual([expect.objectContaining({ cause: 'paused', actualMs: 1900, normalMs: null })]);
	});

	it('several stops are named together', () => {
		const { r, moves } = oneStep([['F', 0], ['R', 700], ['U', 850], ['L', 1500], ['D', 1650]]);
		expect(losses(r, crossOf(0.6), moves)).toEqual([expect.objectContaining({ cause: 'paused', actualMs: 1350, normalMs: null })]);
		const short = oneStep([['F', 0], ['R', 450], ['U', 850], ['L', 1300], ['D', 1650]]);
		expect(losses(short.r, crossOf(0.6), short.moves)).toEqual([expect.objectContaining({ cause: 'slow' })]);
	});

	it('an evenly slow step is slow, not stuck', () => {
		const { r, moves } = oneStep([['F', 0], ['R', 600], ['U', 1200], ['L', 1800], ['D', 2400]]);
		expect(losses(r, crossOf(0.6), moves)).toEqual([expect.objectContaining({ cause: 'slow', actualMs: 2400 })]);
	});

	it('quick turns there and back do not make the slow ones around them stops', () => {
		const { r, moves } = oneStep([['F', 0], ["L'", 567], ['D', 817], ['D', 1067], ["D'", 1317], ["D'", 1567], ['U', 2133], ['L', 2700]]);
		expect(losses(r, crossOf(1.2), moves)).toEqual([expect.objectContaining({ cause: 'paused', actualMs: 1566 })]);
	});

	it('the second quarter of a half turn is not the pace of the step', () => {
		const { r, moves } = oneStep([['F', 0], ['F', 80], ['R', 680], ['R', 760], ['U', 1360], ['U', 1440], ['L', 2040], ['L', 2120]]);
		expect(losses(r, crossOf(0.6), moves)).toEqual([expect.objectContaining({ cause: 'slow', actualMs: 2120 })]);
	});

	it('what counts as a stop goes by how long the other steps of the solve stand still', () => {
		// The cross stands still for 1.3 s, every other step for `usual`.
		const solve = (usual: number) => {
			const cross: [string, number][] = [['F', 0], ['R', 1300], ['U', 1400]];
			const f2l: [string, number][] = [['L', 1500], ['D', 1500 + usual], ['B', 1600 + usual]];
			const turns = [...cross, ...f2l].map(([turn, completedAt]) => ({ turn, completedAt }));
			const end = turns[5].completedAt;
			const r: LossStepRow[] = [
				{ step_name: 'cross', step_index: 0, method_name: 'cfop', total_time: 1.4, recognition_time: 0, turn_count: 3 },
				{ step_name: 'f2l_1', step_index: 1, method_name: 'cfop', total_time: (end - 1400) / 1000, recognition_time: 0.1, turn_count: 3 },
			];
			const moves = { turns, stepEnds: [3, 6], undone: undoneSpans(turns, [3, 6], scrambleOf('F R U L D B')) };
			return losses(r, crossOf(0.6), moves)[0];
		};
		expect(solve(200)).toMatchObject({ step: 'cross', cause: 'paused', actualMs: 1300 });
		expect(solve(700)).toMatchObject({ step: 'cross', cause: 'slow' });
	});

	it('undone moves in a step no slower than usual are not a loss', () => {
		const { r, moves } = oneStep([['F', 0], ['L', 100], ['D', 200], ["L'", 300], ['L', 400], ["D'", 500], ["L'", 600], ['R', 700]]);
		expect(losses(r, crossOf(0.7), moves)).toEqual([]);
	});

	it("someone else's solve: undone moves only, a turn or two there and back not among them", () => {
		const undone = oneStep([['F', 0], ['L', 300], ['D', 600], ["L'", 900], ['L', 1200], ["D'", 1500], ["L'", 1800], ['R', 2000]]);
		expect(losses(undone.r, null, undone.moves)).toEqual([
			expect.objectContaining({ cause: 'undone', moves: 6, lossMs: 1800, against: null, usualMs: null }),
		]);
		const fidget = oneStep([['F', 0], ['U', 300], ['R', 600], ["R'", 900], ["U'", 1200], ['R', 2000]]);
		expect(losses(fidget.r, null, fidget.moves)).toEqual([]);
	});

	it('two mistakes in one step are one line', () => {
		const wrong: [string, number][] = [['L', 300], ['D', 600], ["B'", 900], ['B', 1200], ["D'", 1500], ["L'", 1800]];
		const again = wrong.map(([turn, at]): [string, number] => [turn, at + 1800]);
		const { r, moves } = oneStep([['F', 0], ...wrong, ...again, ['R', 4000]]);
		expect(moves.undone![0].map((s) => s.moves)).toEqual([6, 6]);
		expect(losses(r, crossOf(0.6), moves)).toEqual([expect.objectContaining({ cause: 'undone', moves: 12, actualMs: 3600 })]);
	});

	it('nothing at all when a move is missing, step times included', () => {
		const { r, moves } = oneStep([['F', 0], ['R', 4000]]);
		expect(losses(r, crossOf(0.6), moves)).toHaveLength(1);
		expect(losses(r, crossOf(0.6), { ...moves, undone: null })).toEqual([]);
	});
});

describe('step ends from the step times', () => {
	it('line up with the phase engine', () => {
		const phases = [
			"F R U' D2 L", "R U R'", "L' U' L", "R' U' R", "L U L'", "R U R' U R U2 R'", "R U R' U' R' F R2 U' R' U' R U R' F'",
		];
		const turns: { turn: string; completedAt: number }[] = [];
		let t = 0;
		for (const phase of phases) {
			t += 617;
			for (const turn of mv(phase)) {
				turns.push({ turn, completedAt: t });
				t += 143;
			}
		}
		const smart_turns = turns.map((x) => `${x.turn}@${x.completedAt}`).join(' ');
		const stored = stepRowsForStoredSolve({ id: 'a', scramble: invert(phases.join(' ')), dnf: false, smart_turns }, 'cfop')!;
		const light = decodeStepSummary(encodeStepSummary(stored));
		const ends = [5, 8, 11, 14, 17, 24, 38];
		expect(stepEndsFromTimes(stored, turns)).toEqual(ends);
		expect(stepEndsFromTimes(light, turns)).toEqual(ends);
		expect(stepEndsFromTimes(stored.slice(0, 3), turns)).toBeNull();
	});

	describe('with moves of two steps sharing one moment', () => {
		const at = (text: string) =>
			text.split(' ').map((word) => ({ turn: word.split('@')[0], completedAt: Number(word.split('@')[1]) }));
		const step = (step_index: number, total_time: number, turns?: string): LossStepRow => ({ step_name: `s${step_index}`, step_index, total_time, turns });

		it('go by what each step says it was made of', () => {
			const turns = at("R@0 U@400 F@400 D@900 L@900 B@900 R@1500");
			expect(stepEndsFromTimes([step(0, 0.4, 'R U'), step(1, 0.5, 'F D'), step(2, 0.6, 'L B R')], turns)).toEqual([2, 4, 7]);
		});

		it('leave a step made in that moment its move', () => {
			const turns = at('R@0 U@400 F@400 D@900');
			expect(stepEndsFromTimes([step(0, 0.4, 'R U'), step(1, 0, 'F'), step(2, 0.5, 'D')], turns)).toEqual([2, 3, 4]);
		});

		it('see through moves taken back', () => {
			const turns = at("R@0 L@100 L'@200 U@400 U@400 F@900");
			expect(stepEndsFromTimes([step(0, 0.4, 'R U'), step(1, 0.5, 'U F')], turns)).toEqual([4, 6]);
		});

		it('fall to the earlier step when the text is missing or says something else', () => {
			const turns = at('R@0 U@400 F@400 D@900');
			expect(stepEndsFromTimes([step(0, 0.4), step(1, 0.5)], turns)).toEqual([3, 4]);
			expect(stepEndsFromTimes([step(0, 0.4, 'M U'), step(1, 0.5, 'D')], turns)).toEqual([3, 4]);
		});
	});
});

describe('a range of solves', () => {
	const range = (count: number, inRange: boolean, make: (i: number) => LossStepRow[] = () => rows()): Omit<RangeSolve, 'endedAt'>[] =>
		Array.from({ length: count }, (_, i) => ({ rows: make(i), inRange, moves: null }));
	const summarize = (solves: Omit<RangeSolve, 'endedAt'>[]) => {
		const tally = new LossTally();
		solves.forEach((solve, endedAt) => tally.add({ ...solve, endedAt }));
		return tally.summary();
	};

	it('adds up what each step lost and what most of it went to', () => {
		const summary = summarize([
			...range(20, false),
			...range(10, true, (i) => rows(i < 3 ? { f2l_3: [2.9, 1.5] } : i < 5 ? { cross: [3, 0] } : {})),
		]);
		expect(summary).toMatchObject({ measured: 10, averageMs: 640 });
		expect(summary.steps).toEqual([
			{ step: 'cross', solves: 2, lossMs: 2800, cause: null },
			{ step: 'f2l_3', solves: 3, lossMs: 3600, cause: 'waited' },
		]);
	});

	it('keeps the steps in solving order, whichever lost first or most', () => {
		const summary = summarize([
			...range(20, false),
			...range(3, true, (i) => rows([{ pll: [9, 0.5] }, { f2l_4: [3, 0.3] }, { cross: [3, 0] }][i] as any)),
		]);
		expect(summary.steps.map((s) => s.step)).toEqual(['cross', 'f2l_4', 'pll']);

		const roux = (slow?: string) => ['fb', 'sb', 'cmll', 'lse'].map((step_name, step_index): LossStepRow => ({
			step_name, step_index, method_name: 'roux', total_time: step_name === slow ? 9 : 3, recognition_time: step_index ? 0.3 : 0, turn_count: 9, case_key: step_name === 'cmll' ? 'H-1' : null,
		}));
		const rouxSummary = summarize([...range(12, false, () => roux()), ...range(4, true, (i) => roux(['lse', 'cmll', 'sb', 'fb'][i]))]);
		expect(rouxSummary.steps.map((s) => s.step)).toEqual(['fb', 'sb', 'cmll', 'lse']);
	});

	it('averages over every solve it could measure, the ones without a loss included', () => {
		const slow = rows({ cross: [3, 0] });
		expect(summarize([...range(20, false), ...range(4, true, (i) => (i ? rows() : slow))])).toMatchObject({ measured: 4, averageMs: 350 });
		// A new solver's first eight have nothing to be held against, not even their one OLL.
		expect(summarize([...range(10, true), ...range(2, true, (i) => (i ? rows() : slow))])).toMatchObject({ measured: 4, averageMs: 350 });
		expect(summarize(range(5, true))).toMatchObject({ measured: 0, averageMs: 0 });
	});

	it('says how many solves the undone moves were looked for in', () => {
		const span = { from: 0, to: 5, moves: 6, ms: 1300 };
		const small = { from: 0, to: 1, moves: 2, ms: 400 };
		const moves = (undone: any[]): SolveMoves => ({ turns: [{ turn: 'R', completedAt: 0 }], stepEnds: [1, 1, 1, 1, 1, 1, 1], undone: [undone, [], [], [], [], [], []] });
		const solves = range(4, true);
		solves[0].moves = moves([span]);
		solves[1].moves = moves([small]);
		expect(summarize(solves).undone).toEqual({ solves: 1, lossMs: 1300, checked: 2 });
	});

	it('takes nothing from a solve with a missing move', () => {
		const solves = [...range(20, false), ...range(3, true, () => rows({ cross: [5, 0], oll: [4, 0.4] }))];
		for (const solve of solves.slice(20)) solve.moves = { turns: [{ turn: 'R', completedAt: 0 }], stepEnds: [], undone: null };
		expect(summarize(solves)).toEqual({ measured: 0, averageMs: 0, steps: [], undone: { solves: 0, lossMs: 0, checked: 0 } });
	});
});
