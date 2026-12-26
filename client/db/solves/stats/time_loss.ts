import { fetchSolves, FilterSolvesOptions } from '../query';
import { Solve } from '../../../../server/schemas/Solve.schema';
import { normalizeWcaEventBucket } from '../../../../shared/solve';
import { parseSmartTurns } from '../../../../shared/smart_cube/parse_turns';
import { startStateFromScramble } from '../../../../shared/util/solve/start_state';
import {
	LossStepRow,
	LossSummary,
	LossTally,
	MeasuredStep,
	measuredSteps,
	solveLosses,
	SolveLoss,
	SolveMoves,
	StepHistory,
	stepEndsFromTimes,
	undoneSpans,
} from '../../../../shared/util/solve/time_loss';
import { solveStepRows } from './step_rows';

/** Solves that can say what is normal: finished ones, timed on a smart cube. */
const COUNTED: FilterSolvesOptions = { from_timer: true, dnf: false, is_smart_cube: true, time: { $gt: 0 } };

// Playing a solve's moves through a cube costs about a millisecond on a phone, and the stats
// section asks for the same few hundred on every redraw. The moves never change, the steps they
// are divided into can: the server's answer replaces the device's own.
const playedMoves = new Map<string, { from: string; moves: SolveMoves | null }>();
const PLAYED_LIMIT = 400;

/** What the solve's moves add to its steps; null when they are not on the device. */
export function solveMoves(solve: Pick<Solve, 'id' | 'smart_turns' | 'scramble' | 'solve_method_steps'>): SolveMoves | null {
	if (!solve.smart_turns) return null;
	const rows = solveStepRows<LossStepRow>(solve);
	const from = [solve.smart_turns, ...rows.map((r) => `${r.step_name},${r.total_time},${r.turns}`)].join('|');
	const known = playedMoves.get(solve.id);
	if (known?.from === from) return known.moves;

	const turns = parseSmartTurns(solve.smart_turns);
	const stepEnds = stepEndsFromTimes(rows, turns);
	const undone = undoneSpans(turns, stepEnds || [turns.length], startStateFromScramble(solve.scramble));
	// Moves that solve the scramble but do not line up with the steps say nothing about them.
	const moves = undone && !stepEnds ? null : { turns, stepEnds: stepEnds || [], undone };
	if (playedMoves.size >= PLAYED_LIMIT) playedMoves.delete(playedMoves.keys().next().value);
	playedMoves.set(solve.id, { from, moves });
	return moves;
}

/**
 * Where one solve lost time, largest first. `own` is a solve in this device's history; someone
 * else's is never held against it. A DNF gets no verdict.
 */
export function getSolveLosses(solve: Solve, own: boolean): SolveLoss[] {
	if (solve.dnf) return [];
	const steps = measuredSteps(solveStepRows<LossStepRow>(solve));
	if (!steps.length) return [];
	return solveLosses(steps, own ? historyBefore(solve, steps) : null, solveMoves(solve));
}

/** The solver's normals for these steps from the solves made before this one, newest first until each is full. */
function historyBefore(solve: Solve, steps: MeasuredStep[]): StepHistory {
	// No subset is a bucket of its own: left open, it takes in the drills of every subset.
	const bucket = normalizeWcaEventBucket(solve.cube_type, solve.scramble_subset);
	const history = new StepHistory();
	let wanted = steps.flatMap((s) => [s.key, s.generalKey]).filter((key): key is string => !!key);
	for (const earlier of fetchSolves({ ...COUNTED, ...bucket, ended_at: { $lt: Number(solve.ended_at) } as any })) {
		if (!wanted.length) break;
		// A rare case can take the whole history to fill, and looking for its name in the summary
		// is far cheaper than reading the row.
		const summary: string | null = (earlier as any).step_summary;
		if (summary && !wanted.some((key) => summary.includes(key.slice(key.lastIndexOf(':') + 1)))) continue;
		for (const s of measuredSteps(solveStepRows<LossStepRow>(earlier))) {
			for (const key of [s.key, s.generalKey]) if (key && wanted.includes(key)) history.addTo(key, s);
		}
		wanted = wanted.filter((key) => !history.isFull(key));
	}
	return history;
}

/**
 * Where the solves of a filter lost time. Each is measured against the solves before it in its
 * whole bucket, whichever season or cube the filter narrows the page to. Returns the work, not
 * the answer: call it until it gives one, each call stops once `budgetMs` is spent.
 */
export function startLossSummary(filter: FilterSolvesOptions, lastN?: number | null): (budgetMs?: number) => LossSummary | null {
	const { session_id, cube_id, ...bucket } = filter as any;
	const inRange = new Set(fetchSolves({ ...filter, ...COUNTED }, lastN ? { limit: lastN } : undefined).map((s) => s.id));
	const history = fetchSolves({ ...bucket, ...COUNTED }).reverse();
	const tally = new LossTally();
	let next = 0;
	return (budgetMs = Infinity) => {
		const until = performance.now() + budgetMs;
		while (next < history.length) {
			const solve = history[next++];
			const counted = inRange.has(solve.id);
			tally.add({ rows: solveStepRows<LossStepRow>(solve), inRange: counted, moves: counted ? solveMoves(solve) : null, endedAt: Number(solve.ended_at) });
			if (performance.now() > until) return null;
		}
		return tally.summary();
	};
}
