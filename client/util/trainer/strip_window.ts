/**
 * Which places of the round the session strip draws when they do not all fit: the last five before
 * the current one, the current one, and how many come after. While fewer have passed, the next
 * places take the free room, so the strip keeps its width from the first case to the last.
 */
const BEFORE = 5;

export interface StripWindow {
	/** Drawn places, from `start` up to (not including) `end`. */
	start: number;
	end: number;
	/** Places after `end`, written as one "+n"; 0 when the last one is drawn. */
	more: number;
}

export function stripWindow(length: number, index: number, fits: number): StripWindow {
	if (length <= fits) return {start: 0, end: length, more: 0};
	const room = Math.max(2, Math.min(fits, BEFORE + 2));
	const start = Math.min(Math.max(0, index - (room - 2)), length - room);
	// The last place drawn is the round's last, or the "+n" stands there.
	return start + room === length ? {start, end: length, more: 0} : {start, end: start + room - 1, more: length - (start + room - 1)};
}
