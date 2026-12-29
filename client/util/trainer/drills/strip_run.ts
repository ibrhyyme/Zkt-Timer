/**
 * What the strip of a practice without a stop draws in the room it has: the last finished ones, the
 * one on the cube, and numbers for those still to come. Scrolled back it shows finished ones only.
 */
export interface StripRun {
	/** Finished ones drawn, from `start` up to (not including) `end`. */
	start: number;
	end: number;
	/** Numbers after the current one. */
	next: number;
}

interface Args {
	/** Squares that fit, a gap between any two. */
	width: number;
	tile: number;
	gap: number;
	/** Squares side by side for one of them: OLL and PLL are two. */
	span: 1 | 2;
	done: number;
	/** Still to come after the current one; null for no end. */
	left: number | null;
	/** Nothing is on the cube any more: the summary. */
	over: boolean;
	/** Where the finished ones end when scrolled back, null to follow along. */
	until: number | null;
}

/** Numbers that keep their place while there are enough finished ones to fill the strip. */
const NEXT = {1: 3, 2: 2};

export function stripRun({width, tile, gap, span, done, left, over, until}: Args): StripRun {
	if (!tile) return {start: done, end: done, next: 0};
	const one = span * tile + gap;
	const room = width + gap;
	if (over || until !== null) {
		const fits = Math.floor(room / one);
		// Back at the first ones the row stays full.
		const end = Math.max(until ?? done, Math.min(done, fits));
		return {start: Math.max(0, end - fits), end, next: 0};
	}
	const square = tile + gap;
	const kept = Math.min(left ?? Infinity, NEXT[span]);
	const past = Math.min(done, Math.max(0, Math.floor((room - one - kept * square) / one)));
	const next = Math.max(0, Math.floor((room - (past + 1) * one) / square));
	return {start: done - past, end: done, next: Math.min(next, left ?? Infinity)};
}
