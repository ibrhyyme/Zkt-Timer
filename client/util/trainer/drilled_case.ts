/**
 * The moves drilled for a case that came up: its algorithm, with a random U turn before (and after,
 * PLL and ZBLL) when that is on.
 *
 * Drawn once for each time a case comes up, by the training screen. The picture, the scramble, the
 * 3D cube, the move list and the tracker all read this one draw: with a draw of their own, two of
 * them would show or expect different cases.
 */
import type {CheckedAlgorithm} from '../../components/trainer/types';
import {buildRandomAUFAlg, cleanAlgorithmForCubing, ensureCubingReady} from './algorithm_engine';
import {algTurns} from './case_cube';
import {ensureKPuzzleReady} from './pattern_utils';

export interface DrilledCase {
	card: CheckedAlgorithm;
	moves: string[];
}

export async function drillCase(card: CheckedAlgorithm, randomizeAUF: boolean): Promise<DrilledCase> {
	await ensureCubingReady();
	await ensureKPuzzleReady();
	// cleanAlgorithmForCubing: Rw→r, smart quotes, single-move parens. Alternatives need it.
	const text = cleanAlgorithmForCubing(card.algorithm);
	// A group done more than once, "(R U)2", is written out: from here on it is one move after another.
	const moves = (/\)\s*[\d']/.test(text) && algTurns(text)) || text.split(/\s+/);
	return {card, moves: buildRandomAUFAlg(moves, card.category, randomizeAUF)};
}

/** The draw, if it belongs to the case on the screen now: this appearance of it, not an earlier one. */
export function drilledFor(drawn: DrilledCase | null, card: CheckedAlgorithm | null): DrilledCase | null {
	return drawn !== null && drawn.card === card ? drawn : null;
}
