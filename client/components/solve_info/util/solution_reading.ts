import { SolveMethodStep } from '../../../@types/generated/graphql';
import { Solve } from '../../../../server/schemas/Solve.schema';
import { ParsedTurn, parseSmartTurns } from '../../../../shared/smart_cube/parse_turns';
import { Frame, framesAlongTokens, ReconstructionToken, splitTurnsBySteps } from '../../../../shared/smart_cube/rotation_reconstruction';
import { reconstructFromState } from '../../../../shared/smart_cube/state_reconstruction';
import { solveMoves } from '../../../db/solves/stats/time_loss';
import { getCrossRotation, getCrossSide, transformMoves } from './cross_rotation';
import { f2lSlotFaces, SlotFaces } from './f2l_slots';
import { getSolveStepsWithoutParents } from './solution';
import { insertUndone, keptSteps, stepMovesWithUndone, UndoneRun, undoneRuns, withoutUndone } from './undone_moves';
import type { LastLayerAlgs } from '../solution_info/useLastLayerAlgs';

/** What the Solution tab, the replay and the solve video work out of a solve before reading its moves. */
export interface SolutionParts {
	stepNames: SolveMethodStep['step_name'][];
	/** Whole-cube rotation that puts the cross face down. */
	rotation: string;
	/** Moves made and taken back (the card's mistakes, whether or not they cost time). */
	runs: UndoneRun[];
	stepEnds: number[];
	/** Each step's [start, end) of the raw turns; null when the steps do not line up with them. */
	ranges: [number, number][] | null;
	/**
	 * The two side colours of the slot each F2L step filled, played out on a cube from the
	 * recorded turns; any smart solve has them, gyro or not.
	 */
	slotFaces: (SlotFaces | null)[] | null;
}

export function solutionParts(solve: Solve): SolutionParts {
	const steps = getSolveStepsWithoutParents(solve);
	const stepNames = steps.map((s) => s.step_name);
	const cross = steps.find((s) => s.step_name === 'cross');
	const rotation = cross ? getCrossRotation(solve.scramble, cross.turns) : '';
	const moves = solveMoves(solve);
	const runs = undoneRuns(moves);
	const stepEnds = moves?.stepEnds || [];
	if (!solve.smart_turns) return { stepNames, rotation, runs, stepEnds, ranges: null, slotFaces: null };

	const turns = parseSmartTurns(solve.smart_turns).map((tu) => tu.turn);
	// The step moves do not say where moves that cancel out belong; the steps' times do.
	const ranges = runs.length
		? stepEnds.map((end, i): [number, number] => [i ? stepEnds[i - 1] : 0, end])
		: splitTurnsBySteps(turns, steps.map((s) => s.turns || ''));
	const crossFace = cross ? getCrossSide(solve.scramble, cross.turns) : null;
	const slotFaces = solve.scramble && ranges ? f2lSlotFaces(solve.scramble, turns, ranges, stepNames, crossFace) : null;
	return { stepNames, rotation, runs, stepEnds, ranges, slotFaces };
}

/**
 * A smart solve's moves as the solver held the cube: the rotation each step was held with,
 * slices put together, a known OLL / PLL written as that algorithm (state_reconstruction.ts).
 * Read from the moves and the cube's state alone. The Solution tab's rows, the replay and the
 * solve video all take this one reading.
 */
export interface SolutionReading {
	holding: string;
	stepNames: string[];
	/** Position of each step's first token. */
	offsets: number[];
	byStep: ReconstructionToken[][];
	/** One replay position per token: the core turns behind it, none for a rotation. */
	moves: { move: string; relativeMs: number; stepIdx: number }[];
	/** How the cube was held with i tokens played. */
	frames: Frame[];
	/** Time of the first turn on the solve's time base. */
	t0: number;
}

function readingOf(byStep: ReconstructionToken[][], stepNames: string[], holding: string, turns: ParsedTurn[]): SolutionReading {
	const offsets: number[] = [];
	let at = 0;
	for (const stepTokens of byStep) {
		offsets.push(at);
		at += stepTokens.length;
	}
	const t0 = turns[0].completedAt;
	return {
		holding,
		stepNames,
		offsets,
		byStep,
		moves: byStep.flatMap((stepTokens, stepIdx) =>
			stepTokens.map((k) => ({ move: k.raws.map((r) => turns[r].turn).join(' '), relativeMs: k.t - t0, stepIdx }))
		),
		frames: framesAlongTokens(byStep.flat(), holding),
		t0,
	};
}

export function readSolution(solve: Pick<Solve, 'smart_turns'>, parts: SolutionParts, algs: LastLayerAlgs | null): SolutionReading | null {
	const { stepNames, ranges, runs, stepEnds, slotFaces, rotation } = parts;
	const turns = parseSmartTurns(solve.smart_turns);
	if (!turns.length || !ranges) return null;
	// Read without the moves taken back, which change nothing, and put them in after.
	const kept = withoutUndone(turns, runs);
	const keptRanges = runs.length ? keptSteps(kept, stepEnds) : ranges;
	const { holding, tokens } = reconstructFromState(
		kept.turns,
		keptRanges.map((range, i) => ({
			range,
			slot: slotFaces?.[i] ? ([slotFaces[i]!.left, slotFaces[i]!.right] as const) : null,
			algs: stepNames[i] === 'oll' ? algs?.oll : stepNames[i] === 'pll' ? algs?.pll : null,
		})),
		rotation
	);
	const readByStep = keptRanges.map(([start, end]) => tokens.filter((k) => k.rawStart >= start && k.rawStart < end));
	const byStep = runs.length ? insertUndone(readByStep, holding, turns, kept.index, stepEnds, runs) : readByStep;
	return readingOf(byStep, stepNames, holding, turns);
}

/**
 * The same for a solve without a gyro, as the tab's plain rows write it: each step's tidied
 * turns, seen from one holding with the cross face down.
 */
export function readPlainSolution(solve: Pick<Solve, 'smart_turns'>, parts: SolutionParts): SolutionReading | null {
	const { stepNames, ranges, runs, rotation } = parts;
	const turns = parseSmartTurns(solve.smart_turns);
	if (!turns.length || !ranges) return null;
	const byStep = ranges.map(([start, end]) => {
		const written = (to: number) =>
			stepMovesWithUndone(turns, [start, to], runs.filter((r) => r.from < to).map((r) => ({ from: r.from, to: Math.min(r.to, to - 1) })));
		return written(end).map(({ move }, i): ReconstructionToken => {
			// The turn it began with: the last one before which it was not written yet.
			let raw = end - 1;
			while (raw > start && written(raw).length > i) raw--;
			return { move: transformMoves(move, rotation), kind: 'turn', raws: [raw], rawStart: raw, rawEnd: raw + 1, t: turns[raw].completedAt };
		});
	});
	return readingOf(byStep, stepNames, rotation, turns);
}
