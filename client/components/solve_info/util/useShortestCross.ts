import { useEffect, useMemo, useState } from 'react';
import { Solve } from '../../../../server/schemas/Solve.schema';
import { solveMoves } from '../../../db/solves/stats/time_loss';
import { solveStepRows } from '../../../db/solves/stats/step_rows';
import { LossStepRow, measuredSteps } from '../../../../shared/util/solve/time_loss';
import { solveCrossAsync } from '../../../util/cross-solver/worker-manager';
import { getCrossSide } from './cross_rotation';

const FACE_TURNS_ONLY = /^\s*([URFDLB][2']?\s*)+$/;

interface CrossTask {
	scramble: string;
	/** The face the solver really made the cross on. */
	face: string;
	made: number;
}

/**
 * The cross this solve can be measured on: its own moves and nothing else's. Null for a pair
 * put in along with it, for moves that do not solve the scramble, and for a boundary that
 * cannot be told.
 */
function crossTask(solve: Solve): CrossTask | null {
	if (solve.dnf || !FACE_TURNS_ONLY.test(solve.scramble || '') || !solveMoves(solve)?.undone) return null;
	const rows = solveStepRows<LossStepRow & { turns?: string }>(solve);
	const cross = rows.find((row) => row.step_name === 'cross');
	if (!cross?.turn_count || !cross.turns || !measuredSteps(rows)[0].key) return null;
	const face = getCrossSide(solve.scramble, cross.turns);
	return face ? { scramble: solve.scramble, face, made: cross.turn_count } : null;
}

export interface ShortestCross {
	made: number;
	/** Null until the solver answers. */
	best: number | null;
}

/** The solver's cross against the shortest there was; null when there is nothing to say. */
export function useShortestCross(solve: Solve): ShortestCross | null {
	const task = useMemo(() => crossTask(solve), [solve.id, solve.smart_turns, solve.scramble, solve.dnf, solveStepRows(solve)]);
	const [answer, setAnswer] = useState<{ task: CrossTask; best: number | null } | null>(null);

	useEffect(() => {
		if (!task) return undefined;
		let current = true;
		const done = (best: number | null) => {
			if (current) setAnswer({ task, best });
		};
		solveCrossAsync(task.scramble, 'cross')
			.then((results) => done(results.find((r) => r.face[0] === task.face)?.moveCount ?? null))
			.catch(() => done(null));
		return () => {
			current = false;
		};
	}, [task]);

	if (!task) return null;
	if (answer?.task !== task) return { made: task.made, best: null };
	return answer.best && answer.best < task.made ? { made: task.made, best: answer.best } : null;
}
