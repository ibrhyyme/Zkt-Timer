import type {SolutionReading} from '../../components/solve_info/util/solution_reading';

/**
 * The moves written under the cube in the camera-less solve video: the running step's, as the
 * solve card's Solution tab writes them. Pure timing and layout; draw.ts paints it.
 */

export interface ReelMove {
	text: string;
	/** When its (first) turn was reported, ms from the timer's start. */
	atMs: number;
}

/**
 * A turn is reported once the layer is home, so its animation starts this much earlier and its
 * spring first reaches the slot at the report (the turn animator's unhurried peak, ~90 ms): the
 * drawn layer moves with the hand in the footage instead of following it (owner, 2026-12-22).
 * Its written move lights up with it.
 */
export const TURN_LEAD_MS = 90;
/** A step's last move stays up this long before the next step takes the panel, unless that one starts sooner. */
const STEP_HOLD_MS = 350;

/** The reading's moves per phase of the timeline (`keys`), empty for a skipped one. */
export function movesByPhase(reading: SolutionReading, keys: string[]): ReelMove[][] {
	return keys.map((key) => {
		const step = reading.stepNames.indexOf(key);
		return (reading.byStep[step] || []).map((k) => ({text: k.move, atMs: k.t}));
	});
}

export interface PanelState {
	phase: number;
	/** Moves of the phase begun; the last of them is the one being made. */
	begun: number;
}

/** What the panel shows at `ms`: null when no phase has a move. */
export function panelAt(phases: ReelMove[][], ms: number): PanelState | null {
	const used = phases.map((_, i) => i).filter((i) => phases[i].length);
	if (!used.length) return null;
	const startOf = (i: number) => phases[i][0].atMs - TURN_LEAD_MS;
	let at = 0;
	while (at + 1 < used.length) {
		const moves = phases[used[at]];
		if (ms < Math.min(moves[moves.length - 1].atMs + STEP_HOLD_MS, startOf(used[at + 1]))) break;
		at++;
	}
	const phase = used[at];
	return {phase, begun: phases[phase].filter((m) => m.atMs - TURN_LEAD_MS <= ms).length};
}

export interface MovesLayout {
	size: number;
	rows: number;
	/** Per phase, each move's line and left edge; the lines never reflow while the phase plays. */
	places: {row: number; x: number}[][];
}

/**
 * One text size for the whole video: the largest of `sizes` at which every step fits in `rows`
 * lines. Where even the smallest does not (a very long step) its lines are shown `rows` at a time.
 */
export function layoutMoves(phases: ReelMove[][], width: (text: string, size: number) => number, maxWidth: number, rows: number, sizes: number[], gapEm: number): MovesLayout {
	const place = (moves: ReelMove[], size: number) => {
		let row = 0;
		let x = 0;
		return moves.map((m) => {
			const w = width(m.text, size);
			if (x > 0 && x + w > maxWidth) {
				row++;
				x = 0;
			}
			const spot = {row, x};
			x += w + gapEm * size;
			return spot;
		});
	};
	let layout: MovesLayout | null = null;
	for (const size of sizes) {
		layout = {size, rows, places: phases.map((moves) => place(moves, size))};
		if (layout.places.every((p) => !p.length || p[p.length - 1].row < rows)) break;
	}
	return layout!;
}
