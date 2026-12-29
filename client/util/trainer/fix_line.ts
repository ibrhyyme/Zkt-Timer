/**
 * The line of the smart cube study that says which turns to take back ("Fix: ..."). It is for a
 * mistake. Whoever solves the case with another algorithm is off the drilled one in nearly every
 * turn, and needs no list of what to undo.
 */
import {getInverseMove, simplifyAlg} from './algorithm_engine';
import {sliceIn} from './holding';

/** This many turns to take back can be a mistake, more are another way to solve the case. */
export const FIX_MOVES = 6;

/**
 * What takes these turns back, as short as it can be written. A slice of `alg` is taken back as one:
 * its two sides by themselves would leave the cube turned in the hand, and the next turn is another side's.
 */
export function undoTurns(bad: string[], alg: string[] = []): string[] {
	if (bad.length === 0) return [];
	const made: string[] = [];
	for (const turn of bad) {
		const slice = made.length > 0 && sliceIn(alg, [made[made.length - 1], turn]);
		if (slice) made[made.length - 1] = slice;
		else made.push(turn);
	}
	return simplifyAlg(made.map(getInverseMove).reverse().join(' ')).split(' ').filter(Boolean);
}

/** A slice is two sides turned, a half one four: they come a quarter at a time. */
const sidesIn = (turn: string) => (/^[MES]/.test(turn) ? (turn.includes('2') ? 4 : 2) : 1);

/** Is the case being solved another way? Once it is, until the algorithm is followed again (`bad` empty). */
export function goesOwnWay(was: boolean, bad: string[], alg: string[] = []): boolean {
	return bad.length > 0 && (was || undoTurns(bad, alg).reduce((sum, turn) => sum + sidesIn(turn), 0) > FIX_MOVES);
}
