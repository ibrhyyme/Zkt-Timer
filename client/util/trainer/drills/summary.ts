/** The numbers beside a drill and at its end, from what was done in it. */
import type {CaseSolve} from './cases_round';
import type {DrillCase, F2LPair, F2LSummary, FlowSolve, FlowSummary, MeanAndBest} from './types';

const SLOWEST = 3;

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

function meanAndBest(values: number[]): MeanAndBest {
	return values.length > 0 ? {mean: Math.round(mean(values)), best: Math.min(...values)} : {mean: null, best: null};
}

const worst = (values: number[]) => (values.length > 0 ? Math.max(...values) : null);

/** The slowest cases, one row for each: the times of a case that came more than once are put together. */
function slowest<T, Row extends {ms: number}>(
	done: T[],
	caseOf: (one: T) => DrillCase,
	rowOf: (all: T[]) => Row
): (Row & {case: DrillCase})[] {
	const byCase = new Map<string, T[]>();
	for (const one of done) {
		const {category, name} = caseOf(one);
		const key = `${category}::${name}`;
		byCase.set(key, [...(byCase.get(key) ?? []), one]);
	}
	return [...byCase.values()]
		.map((all) => ({case: caseOf(all[0]), ...rowOf(all)}))
		.sort((a, b) => b.ms - a.ms)
		.slice(0, SLOWEST);
}

const isNumber = (value: number | null): value is number => value !== null;

export function flowSummary(solves: FlowSolve[]): FlowSummary {
	const plls = solves.flatMap(({pll}) => (pll ? [pll] : []));
	return {
		count: solves.length,
		clean: solves.filter(({clean}) => clean).length,
		worstMs: worst(solves.map(({totalMs}) => totalMs)),
		oll: meanAndBest(solves.map(({ollMs}) => ollMs)),
		recognition: meanAndBest(plls.map(({recognitionMs}) => recognitionMs)),
		pll: meanAndBest(plls.map(({solveMs}) => solveMs)),
		total: meanAndBest(solves.map(({totalMs}) => totalMs)),
		slowestOll: slowest(
			solves,
			({oll}) => oll,
			(all) => ({ms: Math.round(mean(all.map(({ollMs}) => ollMs)))})
		),
		slowestPll: slowest(
			plls,
			(pll) => pll.case,
			(all) => {
				const recognitionMs = Math.round(mean(all.map((pll) => pll.recognitionMs)));
				const solveMs = Math.round(mean(all.map((pll) => pll.solveMs)));
				return {recognitionMs, solveMs, ms: recognitionMs + solveMs};
			}
		),
	};
}

export function casesSummary(solves: CaseSolve[]) {
	return {
		count: solves.length,
		clean: solves.filter(({clean}) => clean).length,
		worstMs: worst(solves.map(({totalMs}) => totalMs)),
		recognition: meanAndBest(solves.map(({recognitionMs}) => recognitionMs).filter(isNumber)),
		execution: meanAndBest(solves.map(({executionMs}) => executionMs)),
		total: meanAndBest(solves.map(({totalMs}) => totalMs)),
		slowest: slowest(
			solves,
			(solve) => solve.case,
			(all) => ({ms: Math.round(mean(all.map(({totalMs}) => totalMs)))})
		),
	};
}

export function f2lSummary(pairs: F2LPair[], broken: number): F2LSummary {
	const named = pairs.filter((pair) => pair.case !== null);
	return {
		count: pairs.length,
		broken,
		worstMs: worst(pairs.map(({totalMs}) => totalMs)),
		wait: meanAndBest(pairs.map(({waitMs}) => waitMs).filter(isNumber)),
		solve: meanAndBest(pairs.map(({solveMs}) => solveMs)),
		total: meanAndBest(pairs.map(({totalMs}) => totalMs)),
		slowest: slowest(
			named,
			(pair) => pair.case!,
			(all) => {
				const {turns, caseTurns} = all.reduce((a, b) => (b.totalMs > a.totalMs ? b : a));
				return {ms: Math.round(mean(all.map(({totalMs}) => totalMs))), turns, caseTurns};
			}
		),
	};
}
