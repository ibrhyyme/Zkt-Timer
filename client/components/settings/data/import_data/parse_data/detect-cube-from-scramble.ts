// Reads the cube a scramble was written for out of its notation. A csTimer session can hold
// solves of different cubes, so every solve is looked at on its own; the session's cube only
// decides what the notation leaves open. Null means the notation says nothing, and the
// caller falls back to the session.

export interface DetectedBucket {
	cube_type: string;
	scramble_subset: string;
}

// Old notation (r, 3r, 2R) reads the same on every big cube; csTimer's lengths tell them apart.
// Its edge trainers have no fixed length, and never turn an inner F layer.
const OLD_BIG_CUBE_LENGTHS: Record<number, string> = { 40: '444', 60: '555', 80: '666', 100: '777' };

/** Session event of the 3x3 last layer trainers, whose scrambles can be as short as a 2x2 one. */
export const LAST_LAYER = 'll';

const WIDE = /^3?[RUFLDB]w[2']?$/;

function detectEvent(s: string, sessionEvent?: string | null): string | null {
	// Clock pins come first: some Clock notations have parentheses too.
	if (/\b(ALL|UR|DR|UL|DL)[0-9]+[+-]/.test(s)) return 'clock';
	if (/(\+\+|--)/.test(s)) return 'minx';
	if (/[/(),]/.test(s) && !/[a-z]/i.test(s)) return 'sq1';

	const moves = s.split(/\s+/);

	// A blindfolded scramble ends with up to two wide turns that only reorient the cube.
	const body = [...moves];
	while (body.length && moves.length - body.length < 2 && WIDE.test(body[body.length - 1])) body.pop();
	const every = (move: RegExp) => body.length > 0 && body.every((m) => move.test(m));

	if (body.some((m) => /^3[RUFLDB]w/.test(m))) return moves.length > 90 ? '777' : '666';
	if (body.some((m) => WIDE.test(m))) return moves.length > 50 ? '555' : '444';

	if (every(/^[ULRBulrb]'?$/) && /[ulrb]/.test(s)) return 'pyram';
	if (every(/^[23]?[RUFLDBrufldb][2']?$/) && /[rufldb]|[23][RUFLDB]/.test(s)) {
		return /f|[23]F/.test(s) ? OLD_BIG_CUBE_LENGTHS[moves.length] ?? null : null;
	}
	if (!every(/^[RUFLDBMESxyz][2']?$/)) return null;

	// Skewb never has a double turn or an F, 2x2 has only R, U and F, both stay under 12 moves.
	const skewbTurns = every(/^[ULRB]'?$/);
	const twoByTwoTurns = every(/^[RUF][2']?$/);
	if (skewbTurns && (sessionEvent === 'skewb' || sessionEvent === 'pyram')) return sessionEvent;
	if (twoByTwoTurns && sessionEvent === '222') return '222';
	if (sessionEvent === LAST_LAYER) return '333';
	if (skewbTurns && twoByTwoTurns) return null;
	if (skewbTurns && moves.length < 12) return 'skewb';
	if (twoByTwoTurns && moves.length < 12) return '222';

	return '333';
}

// The one cube of a file that does not name it: what most of its first scrambles say. A single
// one can mislead, a short PLL scramble reads like a 2x2 one.
export function detectEventOfFile(scrambles: string[]): string | null {
	const votes: Record<string, number> = {};
	for (const scramble of scrambles.slice(0, 50)) {
		const event = detectCubeFromScramble(scramble)?.scramble_subset;
		if (event) votes[event] = (votes[event] || 0) + 1;
	}
	return Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export function detectCubeFromScramble(
	scramble: string | null | undefined,
	sessionEvent?: string | null
): DetectedBucket | null {
	const event = detectEvent(String(scramble ?? '').trim(), sessionEvent);
	return event ? { cube_type: 'wca', scramble_subset: event } : null;
}
