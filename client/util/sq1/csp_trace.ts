/**
 * Square-1 CSP trace: does a scramble call for the Even or the Odd cubeshape algorithm?
 *
 * The answer comes from the trainer's own "SQ1 CSP" set, not from a fixed counting rule:
 * no single rule fits every case of the set, because CSP sheets move the counting start
 * from shape to shape. So the set itself is the rule. Each case's setup gives a hold (the
 * shape as the sheet holds it, slot for slot). For every hold we pick the start of the
 * count that makes its Even cases trace even and its Odd cases trace odd; a start that
 * works for one state of a hold works for all of them, because an algorithm moves the
 * pieces of a hold the same way whatever they are.
 *
 * A trace reads each layer's pieces from the top end of the slice, clockwise as the
 * renderer draws it, the top layer first. Corners and edges are counted apart; each count
 * splits into the colour pattern (top-coloured pieces before bottom-coloured ones) and
 * the order inside each colour, so the six groups add up to the answer.
 */
import {Sq1State, parseSq1Moves, applyLegalSq1Moves} from './sq1_state';

interface LayerReading {
	base: number; // first slot of the layer
	boundary: number; // slot the count starts from (the top end of the slice)
	dir: number; // -1: clockwise in the renderer's drawing
}

const TOP: LayerReading = {base: 0, boundary: 11, dir: -1};
const BOTTOM: LayerReading = {base: 12, boundary: 5, dir: -1};

export const CSP_CATEGORY = 'SQ1 CSP';

export interface CspCase {
	name: string;
	algorithm: string;
	setup?: string;
}

export interface CspHold {
	key: string;
	shape: string;
	/** Pieces the count start moves on from the slice, per layer. */
	topShift: number;
	bottomShift: number;
	even?: string;
	odd?: string;
}

export type CspGroupId = 'corner_colors' | 'edge_colors' | 'top_corners' | 'bottom_corners' | 'top_edges' | 'bottom_edges';

export interface CspGroup {
	id: CspGroupId;
	odd: boolean;
	/** Piece ids in counting order. */
	pieces: number[];
}

export interface CspTrace {
	shape: string;
	/** The puzzle is turned over (z2) before the twist: the set holds most shape pairs one way up. */
	flipped: boolean;
	/** Twist (top, bottom) that turns the scramble into the hold, in -5..6. */
	twist: [number, number];
	/** The scrambled puzzle turned into the hold. */
	held: Sq1State;
	/** The answer in the user's count: the set's start moved on by the counting offset. */
	odd: boolean;
	/** The answer in the set's own count, which names the algorithm. */
	setOdd: boolean;
	groups: CspGroup[];
	/** The set's algorithm for this hold and the set's answer; missing when the set lacks it. */
	algorithm?: string;
	/** Already a cube shape: with an even set answer there is nothing to do. */
	cubeShape: boolean;
	/** A slot of each piece in counting order, per layer (renderer slot numbers). */
	topOrder: number[];
	bottomOrder: number[];
}

const isCorner = (piece: number) => (piece & 1) === 1;
const isTopColour = (piece: number) => piece < 8;

/**
 * The shape slot for slot: 'e' an edge, 'a' and 'b' the two halves of a corner. The halves
 * matter: a six-corner layer turned by one slot keeps its outline but no longer slashes.
 */
export function sq1ShapeKey(state: Sq1State): string {
	let key = '';
	for (let i = 0; i < 24; i++) {
		const piece = state.pieceAt(i);
		const before = state.pieceAt(i % 12 === 0 ? i + 11 : i - 1);
		key += !isCorner(piece) ? 'e' : before === piece ? 'b' : 'a';
	}
	return key;
}

/** A layer's pieces in counting order, with the slot each one starts the count at. */
function readLayer(state: Sq1State, layer: LayerReading): {piece: number; slot: number}[] {
	const slotAt = (k: number) => (((layer.boundary + layer.dir * k) % 12) + 12) % 12;
	const at = (k: number) => state.pieceAt(layer.base + slotAt(k));
	const first = at(0);
	// A corner across the slice belongs to the end of the count, not its start.
	const straddles = isCorner(first) && at(-1) === first;
	const out: {piece: number; slot: number}[] = [];
	for (let k = 0; k < 12; k++) {
		const piece = at(k);
		if (straddles && piece === first) continue;
		if (!out.some((p) => p.piece === piece)) out.push({piece, slot: layer.base + slotAt(k)});
	}
	if (straddles) out.push({piece: first, slot: layer.base + slotAt(-1)});
	return out;
}

const rotate = <T>(list: T[], by: number): T[] => {
	const n = list.length;
	const start = ((by % n) + n) % n;
	return list.map((_, i) => list[(i + start) % n]);
};

function inversionsOdd(values: number[]): boolean {
	let odd = false;
	for (let i = 0; i < values.length; i++) {
		for (let j = i + 1; j < values.length; j++) if (values[i] > values[j]) odd = !odd;
	}
	return odd;
}

const SOLVED_ORDER = (() => {
	const solved = new Sq1State();
	const order = [...readLayer(solved, TOP), ...readLayer(solved, BOTTOM)].map((p) => p.piece);
	return new Map(order.map((piece, i) => [piece, i]));
})();

/** Odd when the pieces stand in an odd order against the solved puzzle read the same way. */
const orderOdd = (pieces: number[]) => inversionsOdd(pieces.map((p) => SOLVED_ORDER.get(p) as number));

function groupsOf(sequence: number[]): CspGroup[] {
	const group = (id: CspGroupId, pieces: number[], odd: boolean): CspGroup => ({id, odd, pieces});
	const corners = sequence.filter(isCorner);
	const edges = sequence.filter((p) => !isCorner(p));
	// Colour pattern: a bottom-coloured piece counted before a top-coloured one is one swap.
	const colours = (pieces: number[]) => inversionsOdd(pieces.map((p) => (isTopColour(p) ? 0 : 1)));
	return [
		group('corner_colors', corners, colours(corners)),
		group('edge_colors', edges, colours(edges)),
		group('top_corners', corners.filter(isTopColour), orderOdd(corners.filter(isTopColour))),
		group('bottom_corners', corners.filter((p) => !isTopColour(p)), orderOdd(corners.filter((p) => !isTopColour(p)))),
		group('top_edges', edges.filter(isTopColour), orderOdd(edges.filter(isTopColour))),
		group('bottom_edges', edges.filter((p) => !isTopColour(p)), orderOdd(edges.filter((p) => !isTopColour(p)))),
	];
}

function countIn(state: Sq1State, topShift: number, bottomShift: number) {
	const top = rotate(readLayer(state, TOP), topShift);
	const bottom = rotate(readLayer(state, BOTTOM), bottomShift);
	const groups = groupsOf([...top, ...bottom].map((p) => p.piece));
	return {
		groups,
		odd: groups.reduce((odd, g) => odd !== g.odd, false),
		topOrder: top.map((p) => p.slot),
		bottomOrder: bottom.map((p) => p.slot),
	};
}

function invertMoves(moves: number[]): number[] {
	return moves
		.slice()
		.reverse()
		.map((m) => (m === 0 ? 0 : m > 0 ? 12 - m : -(12 + m)));
}

const labelOf = (name: string): boolean | null => (/\(Even\)/i.test(name) ? false : /\(Odd\)/i.test(name) ? true : null);

/** The holds of the trainer's CSP set, keyed by shape slot for slot. */
export function buildCspHolds(cases: CspCase[]): Map<string, CspHold> {
	const byKey = new Map<string, {shape: string; cases: {state: Sq1State; odd: boolean; algorithm: string}[]}>();
	for (const c of cases) {
		const odd = labelOf(c.name);
		if (odd === null) continue;
		const moves = c.setup ? parseSq1Moves(c.setup) : invertMoves(parseSq1Moves(c.algorithm));
		const state = applyLegalSq1Moves(new Sq1State(), moves);
		// A setup that cuts a corner leaves no real shape (three such cases in the set).
		if (!state || !applyLegalSq1Moves(state.clone(), parseSq1Moves(c.algorithm))) continue;
		const key = sq1ShapeKey(state);
		const entry = byKey.get(key) || {shape: c.name.replace(/\s*\((Even|Odd)\)\s*/i, '').trim(), cases: []};
		entry.cases.push({state, odd, algorithm: c.algorithm});
		byKey.set(key, entry);
	}

	const holds = new Map<string, CspHold>();
	for (const [key, entry] of byKey) {
		const sample = entry.cases[0].state;
		const topCount = readLayer(sample, TOP).length;
		const bottomCount = readLayer(sample, BOTTOM).length;
		search: for (let total = 0; total < topCount + bottomCount; total++) {
			for (let topShift = 0; topShift <= total && topShift < topCount; topShift++) {
				const bottomShift = total - topShift;
				if (bottomShift >= bottomCount) continue;
				if (entry.cases.every((c) => countIn(c.state, topShift, bottomShift).odd === c.odd)) {
					holds.set(key, {
						key,
						shape: entry.shape,
						topShift,
						bottomShift,
						even: entry.cases.find((c) => !c.odd)?.algorithm,
						odd: entry.cases.find((c) => c.odd)?.algorithm,
					});
					break search;
				}
			}
		}
	}
	return holds;
}

// Every twist of the solved puzzle: the cube shape however its layers stand.
const CUBE_KEYS = (() => {
	const keys = new Set<string>();
	const solved = new Sq1State();
	for (let u = 0; u < 12; u++) for (let d = 0; d < 12; d++) {
		const s = solved.clone();
		if (u) s.doMove(u);
		if (d) s.doMove(-d);
		keys.add(sq1ShapeKey(s));
	}
	return keys;
})();

const signedTwist = (n: number) => (n > 6 ? n - 12 : n);
const twistCost = (n: number) => Math.min(n, 12 - n);

/** Pieces the user moves the count start on from the set's start, per layer (may be negative). */
export interface CspOffset {
	top: number;
	bottom: number;
}

const NO_OFFSET: CspOffset = {top: 0, bottom: 0};

const TWISTS: [number, number][] = [];
for (let u = 0; u < 12; u++) for (let d = 0; d < 12; d++) TWISTS.push([u, d]);
TWISTS.sort((a, b) => twistCost(a[0]) + twistCost(a[1]) - (twistCost(b[0]) + twistCost(b[1])));

/**
 * The trace of a scramble. Among the holds the scramble can be turned into, one without
 * z2 comes first, then the smallest twist, preferring one for which the set has the
 * algorithm the answer asks for.
 */
export function traceCsp(scramble: string, holds: Map<string, CspHold>, offset: CspOffset = NO_OFFSET): CspTrace | null {
	const start = applyLegalSq1Moves(new Sq1State(), parseSq1Moves(scramble));
	if (!start) return null;
	const turned = start.clone();
	turned.flip();
	let fallback: CspTrace | null = null;
	for (const [flipped, from] of [[false, start], [true, turned]] as const) for (const [u, d] of TWISTS) {
		const held = from.clone();
		if (u) held.doMove(u);
		if (d) held.doMove(-d);
		const hold = holds.get(sq1ShapeKey(held));
		if (!hold) continue;
		const setOdd = countIn(held, hold.topShift, hold.bottomShift).odd;
		const count = countIn(held, hold.topShift + offset.top, hold.bottomShift + offset.bottom);
		const trace: CspTrace = {
			shape: hold.shape,
			flipped,
			twist: [signedTwist(u), signedTwist(d)],
			held,
			odd: count.odd,
			setOdd,
			groups: count.groups,
			algorithm: setOdd ? hold.odd : hold.even,
			cubeShape: CUBE_KEYS.has(sq1ShapeKey(held)),
			topOrder: count.topOrder,
			bottomOrder: count.bottomOrder,
		};
		if (trace.algorithm) return trace;
		fallback = fallback || trace;
	}
	return fallback;
}
