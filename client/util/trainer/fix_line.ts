/**
 * The line of the smart cube study that says which turns to take back ("Fix: ..."). It is for a
 * mistake. Whoever solves the case with another algorithm is off the drilled one in nearly every
 * turn, and needs no list of what to undo.
 */
import {getInverseMove, simplifyAlg} from './algorithm_engine';

/** This many turns to take back can be a mistake, more are another way to solve the case. */
export const FIX_MOVES = 6;

/** What takes these turns back, as short as it can be written. */
export function undoTurns(bad: string[]): string[] {
	if (bad.length === 0) return [];
	return simplifyAlg(bad.map(getInverseMove).reverse().join(' ')).split(' ').filter(Boolean);
}

/** Is the case being solved another way? Once it is, until the algorithm is followed again (`bad` empty). */
export function goesOwnWay(was: boolean, bad: string[]): boolean {
	return bad.length > 0 && (was || undoTurns(bad).length > FIX_MOVES);
}
