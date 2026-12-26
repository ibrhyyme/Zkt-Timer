/**
 * Where a smart cube solve lost time: each step against the solver's own normal for it, and
 * the moves that brought the cube back to where it was.
 *
 * Pure functions over step rows (a step summary's rows do) and recorded moves; which solves
 * make up the history is the caller's business (client/db/solves/stats/time_loss.ts). Every
 * rule leans the same way: with too little to go on, say nothing.
 */

import Cube from 'cubejs';
import { ParsedTurn } from '../../smart_cube/parse_turns';
import { getMethod } from './methods';
import { normalizeMove } from './notation';
import { getPrettyMoves } from './pretty_moves';
import { faceletsSolved } from './start_state';

/** How many of the newest earlier samples make up a normal, and the fewest that do. */
export const STEP_WINDOW = 50;
export const STEP_MIN = 10;
export const CASE_WINDOW = 20;
export const CASE_MIN = 8;

/**
 * A step counts as lost time only this far past its normal: the largest of the three. The
 * spread is what decides for real solvers (2.5 median deviations, about 1.7 standard ones).
 */
export const LOSS_MIN_MS = 300;
export const LOSS_MIN_SHARE = 0.2;
export const LOSS_MIN_SPREADS = 2.5;
/** A case with no normal yet is held against the whole step (all PLLs), and only from here on. */
export const GENERAL_MIN_TIMES = 2;

/**
 * Undone moves count as a mistake from here on: three moves and their way back. Below it real
 * solves hold almost only hands kept busy while looking: U U', or U R R' U'. Those are read as
 * standing still (stopsIn).
 */
export const UNDONE_MIN_MOVES = 6;
/**
 * A stretch without progress is a stop from half a second on, and from one and a half times
 * the longest one the solve's other steps usually have: a slower hand is not a stuck one. It
 * also has to stand out from the step's own turning, or an evenly slow step is all stops.
 */
export const STOP_MIN_MS = 500;
export const STOP_MIN_TIMES = 1.5;
export const STOP_MIN_GAPS = 2;
/** A step's stops are named once they make two such stretches, in one piece or in several. */
export const STOPS_MIN = 2;

export interface LossStepRow {
	step_name?: string | null;
	parent_name?: string | null;
	method_name?: string | null;
	step_index?: number | null;
	total_time?: number | null;
	recognition_time?: number | null;
	turn_count?: number | null;
	skipped?: boolean | null;
	case_set?: string | null;
	case_key?: string | null;
	oll_case_key?: string | null;
	pll_case_key?: string | null;
	/** The step's moves, tidied; a step summary has none. */
	turns?: string | null;
}

/** One step of a solve in whole milliseconds, with what it may be compared with. */
export interface MeasuredStep {
	step: string;
	caseSet: string | null;
	caseKey: string | null;
	totalMs: number;
	recognitionMs: number;
	/** Steps with the same key are compared; null when this one must not be. */
	key: string | null;
	/** A step with cases: the key all of them share, for a case without a normal of its own. */
	generalKey: string | null;
}

const toMs = (seconds: number | null | undefined) => (seconds && seconds > 0 ? Math.round(seconds * 1000) : 0);

/** The rows that hold time of their own, in solve order: F2L's four pairs, not their parent. */
function leafRows(rows: LossStepRow[]): LossStepRow[] {
	return rows
		.filter((r) => r.step_name && !rows.some((child) => child.parent_name === r.step_name))
		.sort((a, b) => (a.step_index ?? 0) - (b.step_index ?? 0));
}

/**
 * A solve's steps with their comparison keys. A step the method recognizes a case for (OLL,
 * PLL, CMLL) is compared with that same case (see `generalKey` for the exception). Left
 * without a key:
 * - a skipped step;
 * - a step the next one was finished along with (an XCross, two pairs at once, an OLL whose
 *   PLL was skipped): its time holds more than the step's own work;
 * - a step sharing its first or last moment with its neighbour. Some cubes send several moves
 *   in one packet with one time, so where one step ended and the next began is unknown. It
 *   reads as a recognition of exactly zero, which only the first step really has.
 */
export function measuredSteps(rows: LossStepRow[]): MeasuredStep[] {
	const leaves = leafRows(rows);
	if (!leaves.length) return [];
	const method = getMethod(leaves[0].method_name);

	const steps = leaves.map((row): MeasuredStep => {
		const step = row.step_name as string;
		const caseKey = row.case_key || row.oll_case_key || row.pll_case_key || null;
		const caseSet = row.case_set || (row.oll_case_key ? 'oll' : row.pll_case_key ? 'pll' : null);
		const totalMs = toMs(row.total_time);
		const stepKey = row.skipped || !totalMs ? null : `${method.id}:${step}`;
		const hasCases = method.caseSpecs.some((spec) => spec.phase === step);
		return {
			step,
			caseSet,
			caseKey,
			totalMs,
			recognitionMs: toMs(row.recognition_time),
			key: hasCases ? stepKey && caseKey && `${stepKey}:${caseKey}` : stepKey,
			generalKey: hasCases ? stepKey : null,
		};
	});
	const leaveOut = (i: number) => {
		steps[i].key = null;
		steps[i].generalKey = null;
	};

	let previous = 0;
	for (let i = 1; i < leaves.length; i++) {
		// No moves of its own: they are the previous step's (jumped over, or folded into it).
		if (!leaves[i].turn_count) {
			leaveOut(previous);
			continue;
		}
		if (!steps[i].recognitionMs) {
			leaveOut(i);
			leaveOut(previous);
		}
		previous = i;
	}
	return steps;
}

function insertSorted(list: number[], value: number) {
	let lo = 0;
	let hi = list.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (list[mid] <= value) lo = mid + 1;
		else hi = mid;
	}
	list.splice(lo, 0, value);
}

/** The median of an already sorted list. */
function sortedMedian(list: number[]): number {
	const half = list.length >> 1;
	return list.length % 2 ? list[half] : (list[half - 1] + list[half]) / 2;
}

export function median(values: number[]): number {
	return sortedMedian([...values].sort((a, b) => a - b));
}

/** The median distance of a sorted list's values from its median, without sorting again. */
function sortedSpread(list: number[], middle: number): number {
	let right = list.length >> 1;
	let left = right - 1;
	const need = (list.length >> 1) + 1;
	let last = 0;
	let beforeLast = 0;
	for (let taken = 0; taken < need; taken++) {
		beforeLast = last;
		const below = left >= 0 ? middle - list[left] : Infinity;
		const above = right < list.length ? list[right] - middle : Infinity;
		if (below < above) {
			last = below;
			left--;
		} else {
			last = above;
			right++;
		}
	}
	return list.length % 2 ? last : (beforeLast + last) / 2;
}

export interface StepNormal {
	totalMs: number;
	/** How far past `totalMs` a step has to be before it counts as lost time. */
	thresholdMs: number;
	count: number;
}

/** The newest samples of one key. Its times stay sorted, so walking a long history is cheap. */
class SampleWindow {
	private samples: { total: number; recognition: number }[] = [];
	private totals: number[] = [];

	constructor(readonly limit: number) {}

	get size() {
		return this.samples.length;
	}

	add(total: number, recognition: number) {
		if (this.samples.length === this.limit) {
			this.totals.splice(this.totals.indexOf(this.samples.shift()!.total), 1);
		}
		this.samples.push({ total, recognition });
		insertSorted(this.totals, total);
	}

	normal(): StepNormal {
		const totalMs = sortedMedian(this.totals);
		const spread = sortedSpread(this.totals, totalMs);
		return {
			totalMs,
			thresholdMs: Math.max(LOSS_MIN_MS, totalMs * LOSS_MIN_SHARE, spread * LOSS_MIN_SPREADS),
			count: this.samples.length,
		};
	}

	recognition(): number {
		return median(this.samples.map((s) => s.recognition));
	}
}

/**
 * The solver's normals. Feed it solves oldest first and ask before adding a solve, and each
 * one is measured only against what came before it.
 */
export class StepHistory {
	private windows = new Map<string, SampleWindow>();

	add(steps: MeasuredStep[]) {
		for (const s of steps) {
			if (s.key) this.addTo(s.key, s);
			if (s.generalKey) this.addTo(s.generalKey, s);
		}
	}

	/** One sample under one key. */
	addTo(key: string, { totalMs, recognitionMs }: MeasuredStep) {
		let window = this.windows.get(key);
		if (!window) {
			window = new SampleWindow(isCaseKey(key) ? CASE_WINDOW : STEP_WINDOW);
			this.windows.set(key, window);
		}
		window.add(totalMs, recognitionMs);
	}

	/** Null when there are too few earlier samples to call anything normal. */
	normalOf(key: string | null): StepNormal | null {
		return this.hasNormal(key) ? this.windows.get(key!)!.normal() : null;
	}

	/** Is there enough behind this key to call anything normal? */
	hasNormal(key: string | null): boolean {
		const window = key ? this.windows.get(key) : undefined;
		return !!window && window.size >= (isCaseKey(key!) ? CASE_MIN : STEP_MIN);
	}

	/** The usual recognition behind a normal. */
	recognitionOf(key: string): number {
		return this.windows.get(key)!.recognition();
	}

	isFull(key: string): boolean {
		const window = this.windows.get(key);
		return !!window && window.size === window.limit;
	}
}

/** "cfop:oll:333_oll_21" against "cfop:f2l_3". */
function isCaseKey(key: string): boolean {
	return key.split(':').length > 2;
}

/** A run of moves that left the cube exactly as it was: indexes into the solve's moves. */
export interface UndoneSpan {
	from: number;
	/** Inclusive. */
	to: number;
	/** Two quarter turns the same way are one move, a turn and its undoing are two. */
	moves: number;
	/** From reaching the state to reaching it again, thinking included. */
	ms: number;
}

/** Enough moves to be a wrong start taken back, not a turn or two there and back. */
export function isMistake(span: UndoneSpan): boolean {
	return span.moves >= UNDONE_MIN_MOVES;
}

/**
 * The moves of each step that went nowhere, one list per entry of `stepEnds` (the exclusive
 * end of each step's run of `turns`).
 *
 * A cube state that comes back means the moves in between did nothing, whatever they were: a
 * turn taken back, a wrong algorithm backed out. The way walked so far is kept as a path; a
 * state already on it closes a loop, and the loop is cut off the path. So R U U' R' is one run,
 * X X' X leaves the last X standing, and two mistakes from the same state stay two. Each step
 * starts a new path. The idea is cuberoot.me's (error_detect.ts, GPL-3.0); the code is our own.
 *
 * Null when the moves do not solve the scramble: one was lost on the way, and the moves around
 * the gap can look like they cancel.
 */
export function undoneSpans(turns: ParsedTurn[], stepEnds: number[], startState: string | undefined): UndoneSpan[][] | null {
	if (!turns.length || !startState) return null;
	const perStep: UndoneSpan[][] = [];
	try {
		const cube = Cube.fromString(startState);
		let state: string = cube.asString();
		let start = 0;
		for (const end of stepEnds) {
			// `moves[k]` is the index of the move that led to `path[k + 1]`.
			const path = [state];
			const moves: number[] = [];
			const runs: [number, number][] = [];
			for (let i = start; i < end; i++) {
				cube.move(normalizeMove(turns[i].turn));
				state = cube.asString();
				const at = path.indexOf(state);
				if (at === -1) {
					path.push(state);
					moves.push(i);
					continue;
				}
				// A turn that leaves the state as it was (a whole-cube rotation) is a run of its own.
				const from = at < moves.length ? moves[at] : i;
				while (runs.length && runs[runs.length - 1][0] >= from) runs.pop();
				runs.push([from, i]);
				path.length = at + 1;
				moves.length = at;
			}
			perStep.push(runs.map(([from, to]) => toSpan(turns, from, to)));
			start = end;
		}
		return start === turns.length && faceletsSolved(state) ? perStep : null;
	} catch {
		return null;
	}
}

function toSpan(turns: ParsedTurn[], from: number, to: number): UndoneSpan {
	let moves = 0;
	let halfOpen = false;
	for (let i = from; i <= to; i++) {
		halfOpen = i > from && !halfOpen && turns[i].turn === turns[i - 1].turn;
		if (!halfOpen) moves++;
	}
	// Nothing comes before the solve's first move, so a run that starts there starts with it.
	const startMs = turns[from > 0 ? from - 1 : from].completedAt;
	return { from, to, moves, ms: Math.max(0, turns[to].completedAt - startMs) };
}

/**
 * Where each step's moves end in `turns`, read from the steps' times. Moves of two steps can share
 * one moment (some cubes send several in one packet); the step's own text then says which are its.
 * Null when they do not fit.
 */
export function stepEndsFromTimes(rows: LossStepRow[], turns: ParsedTurn[]): number[] | null {
	const leaves = leafRows(rows);
	if (!leaves.length || !turns.length) return null;
	const ends: number[] = [];
	let at = 0;
	let time = turns[0].completedAt;
	// Half a millisecond of rounding per step.
	const slack = leaves.length / 2;
	for (const row of leaves) {
		time += (row.total_time || 0) * 1000;
		const start = at;
		while (at < turns.length && turns[at].completedAt <= time + slack) at++;
		for (let end = at; row.turns != null; end--) {
			if (getPrettyMoves(turns.slice(start, end).map((k) => ({ turn: k.turn, timestamp: 0 })), false) === row.turns) {
				at = end;
				break;
			}
			if (end === start || turns[end - 1].completedAt < time - slack) break;
		}
		ends.push(at);
	}
	return at === turns.length ? ends : null;
}

/**
 * - `undone`: moves that cancelled out took at least half of it;
 * - `waited`: at least half of it passed before the first move;
 * - `paused`: at least half of it went to stops after the first move, together;
 * - `slow`: none of these, the step just took longer.
 */
export type LossCause = 'undone' | 'waited' | 'paused' | 'slow';

export interface SolveLoss {
	step: string;
	caseSet: string | null;
	caseKey: string | null;
	/** Time past the solver's normal; for undone moves with no normal to go by, their own time. */
	lossMs: number;
	cause: LossCause;
	/** What the cause names: the wait, the stops together, the step or the undone moves, in time. */
	actualMs: number;
	/** The solver's normal for the same thing; null for stops and for undone moves. */
	normalMs: number | null;
	/** Undone moves only. */
	moves: number | null;
	/**
	 * What `lossMs` is measured from: the same step or case, or every case of the step together
	 * (`general`). Null for undone moves with nothing to go by.
	 */
	against: 'same' | 'general' | null;
	/** The normal of the whole step behind `lossMs`; null when `against` is. */
	usualMs: number | null;
}

/** What a solve's moves add to its steps; null for a solve whose moves are not at hand. */
export interface SolveMoves {
	turns: ParsedTurn[];
	stepEnds: number[];
	/**
	 * Null when the moves do not solve the scramble. The steps were then read from a start
	 * worked back from the end, so their times prove nothing either: such a solve gets no verdict.
	 */
	undone: UndoneSpan[][] | null;
}

/**
 * A step's stretches without progress once it had begun: from one move that counted to the
 * next. Turns that only went there and back do not end one. Mistakes are left out, they are a
 * cause of their own. Empty for a step without moves.
 */
function stretches(moves: SolveMoves, index: number): number[] {
	const start = index > 0 ? moves.stepEnds[index - 1] : 0;
	const spans = moves.undone?.[index] || [];
	const found: number[] = [];
	let since = moves.turns[start]?.completedAt;
	for (let i = start; i < moves.stepEnds[index]; i++) {
		const span = spans.find((s) => i >= s.from && i <= s.to);
		const at = moves.turns[i].completedAt;
		if (span && !isMistake(span)) continue;
		if (!span) found.push(at - since);
		since = at;
	}
	return found;
}

/**
 * The usual time from one turn of a step to the next. Left out are the gaps inside turns there
 * and back, and the second quarter of a half turn: both come quicker than the step's real turns.
 */
function turningPace(moves: SolveMoves, index: number): number {
	const { turns, stepEnds, undone } = moves;
	const start = index > 0 ? stepEnds[index - 1] : 0;
	const gaps: number[] = [];
	let halfOpen = false;
	for (let i = start + 1; i < stepEnds[index]; i++) {
		halfOpen = !halfOpen && turns[i].turn === turns[i - 1].turn;
		if (halfOpen || undone?.[index].some((s) => !isMistake(s) && i > s.from && i <= s.to)) continue;
		gaps.push(turns[i].completedAt - turns[i - 1].completedAt);
	}
	gaps.sort((a, b) => a - b);
	// The lower middle one: of two gaps, one can be the stop.
	return gaps[(gaps.length - 1) >> 1] ?? 0;
}

/**
 * How long a step stood still in all, and how much of that a usual step does not have. Null
 * when it is too little to name.
 */
function stopsIn(moves: SolveMoves, index: number): { totalMs: number; lostMs: number } | null {
	const others = moves.stepEnds.map((_, i) => (i === index ? [] : stretches(moves, i))).filter((s) => s.length);
	const usualMs = others.length ? median(others.map((s) => Math.max(...s))) : 0;
	const stopMs = Math.max(STOP_MIN_MS, usualMs * STOP_MIN_TIMES);
	const standsOutMs = turningPace(moves, index) * STOP_MIN_GAPS;
	const totalMs = stretches(moves, index).reduce((sum, ms) => (ms >= Math.max(stopMs, standsOutMs) ? sum + ms : sum), 0);
	return totalMs >= stopMs * STOPS_MIN ? { totalMs, lostMs: totalMs - usualMs } : null;
}

/** What a step is held against: its own normal, or for a case without one a step twice as long as usual. */
function normalFor(s: MeasuredStep, history: StepHistory): (StepNormal & { against: 'same' | 'general'; key: string }) | null {
	const own = history.normalOf(s.key);
	if (own) return { ...own, against: 'same', key: s.key! };
	const general = history.normalOf(s.generalKey);
	if (!general || s.totalMs < general.totalMs * GENERAL_MIN_TIMES) return null;
	return { ...general, thresholdMs: 0, against: 'general', key: s.generalKey! };
}

/**
 * Where the solve lost time, largest first, one entry per step. `history` holds the solver's
 * earlier solves; null for a solve that is not the viewer's own, which leaves only the moves
 * that cancelled out. A step no slower than usual has lost nothing, undone moves or not.
 */
export function solveLosses(steps: MeasuredStep[], history: StepHistory | null, moves: SolveMoves | null): SolveLoss[] {
	if (moves && !moves.undone) return [];
	const losses: SolveLoss[] = [];
	steps.forEach((s, i) => {
		const spans = (moves?.undone?.[i] || []).filter(isMistake);
		const undoneMs = spans.reduce((sum, span) => sum + span.ms, 0);
		const undone = { cause: 'undone' as const, actualMs: undoneMs, normalMs: null, moves: spans.reduce((sum, span) => sum + span.moves, 0) };
		const base = { step: s.step, caseSet: s.caseSet, caseKey: s.caseKey, moves: null };

		const normal = history && normalFor(s, history);
		if (!normal) {
			if (spans.length) losses.push({ ...base, ...undone, lossMs: undoneMs, against: null, usualMs: null });
			return;
		}
		const lossMs = s.totalMs - normal.totalMs;
		if (lossMs < normal.thresholdMs) return;

		const loss = { ...base, lossMs, against: normal.against, usualMs: normal.totalMs };
		const half = lossMs / 2;
		const usualRecognition = history.recognitionOf(normal.key);
		const stops = moves && stopsIn(moves, i);
		if (undoneMs >= half) {
			losses.push({ ...loss, ...undone });
		} else if (s.recognitionMs - usualRecognition >= half) {
			losses.push({ ...loss, cause: 'waited', actualMs: s.recognitionMs, normalMs: usualRecognition });
		} else if (stops && stops.lostMs >= half) {
			losses.push({ ...loss, cause: 'paused', actualMs: stops.totalMs, normalMs: null });
		} else {
			losses.push({ ...loss, cause: 'slow', actualMs: s.totalMs, normalMs: normal.totalMs });
		}
	});
	return losses.sort((a, b) => b.lossMs - a.lossMs);
}

export interface StepLossTotal {
	step: string;
	/** Solves that lost time in this step, and how much together. */
	solves: number;
	lossMs: number;
	/** What at least half of that time went to; null when nothing did, or the step just took longer. */
	cause: Exclude<LossCause, 'slow'> | null;
}

export interface LossSummary {
	/** Solves of the range that could be measured, with and without a loss. */
	measured: number;
	/** What each of those lost on average. */
	averageMs: number;
	/** Steps that lost time, in the order they are solved. */
	steps: StepLossTotal[];
	/** Mistakes taken back: `checked` solves still had their moves. Part of it is in `steps` too. */
	undone: { solves: number; lossMs: number; checked: number };
}

export interface RangeSolve {
	rows: LossStepRow[];
	/** In the range asked about; the rest only make up the history. */
	inRange: boolean;
	moves: SolveMoves | null;
	endedAt: number;
}

/** Every method's steps in solving order. Two-look CFOP's hold plain CFOP's. */
const STEP_ORDER: string[] = ['cfop2', 'roux', 'zz'].flatMap((id) => getMethod(id).steps);

/**
 * Where a range of solves lost time. Fed the whole history one solve at a time, oldest first,
 * so the caller can spread a long one over several frames.
 */
export class LossTally {
	private history = new StepHistory();
	/** Solves that ended with the latest one: not before it, so not in its history yet. */
	private latest: MeasuredStep[][] = [];
	private latestAt?: number;
	private measured = 0;
	private undone = { solves: 0, lossMs: 0, checked: 0 };
	private byStep = new Map<string, { step: string; solves: number; lossMs: number; causes: Record<LossCause, number> }>();

	add({ rows, inRange, moves, endedAt }: RangeSolve) {
		if (endedAt !== this.latestAt) {
			for (const earlier of this.latest) this.history.add(earlier);
			this.latest = [];
			this.latestAt = endedAt;
		}
		const steps = measuredSteps(rows);
		if (inRange && steps.length) this.count(steps, moves);
		this.latest.push(steps);
	}

	private count(steps: MeasuredStep[], moves: SolveMoves | null) {
		// Moves that do not solve the scramble: the solve gets no verdict (see SolveMoves).
		if (moves && !moves.undone) return;
		if (steps.some((s) => this.history.hasNormal(s.key) || this.history.hasNormal(s.generalKey))) this.measured++;

		for (const loss of solveLosses(steps, this.history, moves)) {
			if (!loss.against) continue;
			let total = this.byStep.get(loss.step);
			if (!total) {
				total = { step: loss.step, solves: 0, lossMs: 0, causes: { undone: 0, waited: 0, paused: 0, slow: 0 } };
				this.byStep.set(loss.step, total);
			}
			total.solves++;
			total.lossMs += loss.lossMs;
			total.causes[loss.cause] += loss.lossMs;
		}

		if (moves) {
			const mistakes = moves.undone!.flat().filter(isMistake);
			this.undone.checked++;
			if (mistakes.length) this.undone.solves++;
			for (const span of mistakes) this.undone.lossMs += span.ms;
		}
	}

	summary(): LossSummary {
		const steps = [...this.byStep.values()].map(({ causes, ...total }): StepLossTotal => {
			const cause = (['undone', 'waited', 'paused'] as const).find((c) => causes[c] >= total.lossMs / 2) ?? null;
			return { ...total, cause };
		});
		steps.sort((a, b) => STEP_ORDER.indexOf(a.step) - STEP_ORDER.indexOf(b.step));
		const lossMs = steps.reduce((sum, s) => sum + s.lossMs, 0);
		return { measured: this.measured, averageMs: this.measured ? lossMs / this.measured : 0, steps, undone: this.undone };
	}
}
