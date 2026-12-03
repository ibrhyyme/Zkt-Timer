/**
 * Square-1 piece state: port of cstimer's sq1.SqCubie, shared by the 2D renderer and the
 * CSP trace. 24 slots (12 top, then 12 bottom), each holding a 4-bit piece id; a corner
 * fills two neighbouring slots with the same id.
 *
 * Piece ids in the solved state:
 * 0 UB, 1 UBL, 2 UL, 3 UFL, 4 UF, 5 UFR, 6 UR, 7 UBR,
 * 8 DF, 9 DFR, a DR, b DBR, c DB, d DBL, e DL, f DFL.
 * Even ids are edges, odd ids corners; ids below 8 carry the top colour.
 */
export class Sq1State {
	ul = 0x011233; // top slots 0-5
	ur = 0x455677; // top slots 6-11
	dl = 0x998bba; // bottom slots 12-17
	dr = 0xddcffe; // bottom slots 18-23
	ml = 0; // middle layer flipped

	clone(): Sq1State {
		const c = new Sq1State();
		c.ul = this.ul;
		c.ur = this.ur;
		c.dl = this.dl;
		c.dr = this.dr;
		c.ml = this.ml;
		return c;
	}

	pieceAt(idx: number): number {
		let ret: number;
		if (idx < 6) {
			ret = this.ul >> ((5 - idx) << 2);
		} else if (idx < 12) {
			ret = this.ur >> ((11 - idx) << 2);
		} else if (idx < 18) {
			ret = this.dl >> ((17 - idx) << 2);
		} else {
			ret = this.dr >> ((23 - idx) << 2);
		}
		return ret & 0xf;
	}

	/**
	 * z2: the whole puzzle turned over around the slice axis. The right half does what a
	 * slash does to it, the left half the same (the slash seen through y2); the middle
	 * turns with both, so its flip does not change.
	 */
	flip(): void {
		const {ul, ur} = this;
		this.ul = this.dr;
		this.ur = this.dl;
		this.dl = ur;
		this.dr = ul;
	}

	/** A positive move twists the top, a negative one the bottom, 0 is the slash. */
	doMove(move: number): void {
		let temp: number;
		move <<= 2;
		if (move > 24) {
			move = 48 - move;
			temp = this.ul;
			this.ul = ((this.ul >>> move) | (this.ur << (24 - move))) & 0xffffff;
			this.ur = ((this.ur >>> move) | (temp << (24 - move))) & 0xffffff;
		} else if (move > 0) {
			temp = this.ul;
			this.ul = ((this.ul << move) | (this.ur >>> (24 - move))) & 0xffffff;
			this.ur = ((this.ur << move) | (temp >>> (24 - move))) & 0xffffff;
		} else if (move === 0) {
			temp = this.ur;
			this.ur = this.dl;
			this.dl = temp;
			this.ml = 1 - this.ml;
		} else if (move >= -24) {
			move = -move;
			temp = this.dl;
			this.dl = ((this.dl << move) | (this.dr >>> (24 - move))) & 0xffffff;
			this.dr = ((this.dr << move) | (temp >>> (24 - move))) & 0xffffff;
		} else {
			move = 48 + move;
			temp = this.dl;
			this.dl = ((this.dl >>> move) | (this.dr << (24 - move))) & 0xffffff;
			this.dr = ((this.dr >>> move) | (temp << (24 - move))) & 0xffffff;
		}
	}
}

const TWIST_RE = /^\s*\(?\s*(-?\d+)\s*,\s*(-?\d+)\s*\)?\s*$/;

/**
 * Moves of a Square-1 sequence, in Sq1State.doMove codes. Reads scrambles ("(1,0)/ (3,3)/")
 * and the trainer's algorithm spelling ("/ -1,-2 / -3,0 /"); the backticks of the
 * random-state generator's phase mark are dropped. A segment that is not a twist is skipped.
 */
export function parseSq1Moves(alg: string): number[] {
	const out: number[] = [];
	const segments = alg.replace(/`/g, '').split('/');
	segments.forEach((seg, i) => {
		const m = TWIST_RE.exec(seg);
		if (m) {
			const top = ((~~Number(m[1]) % 12) + 12) % 12;
			const bottom = ((~~Number(m[2]) % 12) + 12) % 12;
			if (top !== 0) out.push(top);
			if (bottom !== 0) out.push(-bottom);
		}
		if (i < segments.length - 1) out.push(0);
	});
	return out;
}

/** True when every segment is a twist or empty and there is at least one twist. */
export function isSq1Sequence(alg: string): boolean {
	const segments = alg.replace(/`/g, '').split('/');
	return segments.some((seg) => TWIST_RE.test(seg)) && segments.every((seg) => !seg.trim() || TWIST_RE.test(seg));
}

export function applySq1Moves(state: Sq1State, moves: number[]): Sq1State {
	for (const m of moves) state.doMove(m);
	return state;
}

/** A slash is possible when no corner lies across the slice in either layer. */
export function canSlash(state: Sq1State): boolean {
	return [[11, 0], [5, 6], [23, 12], [17, 18]].every(([a, b]) => state.pieceAt(a) !== state.pieceAt(b));
}

/** Applies the moves, or returns null at the first slash that would cut a corner. */
export function applyLegalSq1Moves(state: Sq1State, moves: number[]): Sq1State | null {
	for (const m of moves) {
		if (m === 0 && !canSlash(state)) return null;
		state.doMove(m);
	}
	return state;
}

/** The state a scramble leaves from solved. */
export function sq1StateFromScramble(scramble: string): Sq1State {
	return applySq1Moves(new Sq1State(), parseSq1Moves(scramble));
}

// Faces of each piece (cstimer image.js tables): edges 0, 2, ... have one side colour,
// corners 1, 3, ... two (left, then right, seen from outside).
const EDGE_SIDE = 'R-B-L-F-F-L-B-R-';
const CORNER_SIDES = 'RBBLLFFRRFFLLBBR';

/** The face letters of a piece: its top or bottom face first, then its side(s). */
export function sq1PieceFaces(piece: number): string[] {
	const ud = piece >= 8 ? 'D' : 'U';
	return piece % 2 ? [ud, CORNER_SIDES[piece - 1], CORNER_SIDES[piece]] : [ud, EDGE_SIDE[piece]];
}
