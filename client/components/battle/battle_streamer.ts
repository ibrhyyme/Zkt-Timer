// Offline Battle in Streamer Mode: what a player's half shows in giant digits. Pure, tested in node.
import { timeWidthEm } from '../common/live_time/time_shape';

/** How long both times stay on screen once the round is over, before the halves go back to the score. */
export const STREAMER_HOLD_MS = 10000;

export type HalfStatus = 'RESTING' | 'PRIMING' | 'TIMING' | 'DONE';

interface HalfState {
	status: HalfStatus;
	/** This player has a time in the current round. */
	solved: boolean;
	/** The round's times have been up for STREAMER_HOLD_MS. */
	holdOver: boolean;
}

/**
 * The score fills the half whenever nobody there is solving. A player's own first turn swaps it
 * for the running time, and the finished time stays until the round's hold is over or the next
 * round's cube is ready.
 */
export function streamerView({ status, solved, holdOver }: HalfState): 'score' | 'time' {
	if (status === 'TIMING') return 'time';
	if (status === 'PRIMING') return 'score';
	return solved && !holdOver ? 'time' : 'score';
}

/**
 * How long one player solves alone before their time takes the whole screen. Two players who start
 * together are still a few hundred milliseconds apart, and the screen must not open and close on that.
 */
export const STREAMER_SOLO_DELAY_MS = 500;

/**
 * Whose time takes the whole screen: the one player solving. Once both have been solving at the
 * same time the round stays split, so the first finished time is not covered by the other's.
 */
export function soloSolver(running: Record<1 | 2, boolean>, solvedTogether: boolean): 1 | 2 | null {
	if (solvedTogether || running[1] === running[2]) return null;
	return running[1] ? 1 : 2;
}

/** How long a lone solver's finished time keeps the whole screen before it splits again. */
export const STREAMER_SOLO_LINGER_MS = 2000;

interface CoverState {
	/** Whose time has taken the screen in this round. */
	cover: 1 | 2 | null;
	/** soloSolver() right now. */
	solver: 1 | 2 | null;
	status: Record<1 | 2, HalfStatus>;
	/** The covering player has a time in this round. */
	solved: boolean;
}

/**
 * Whether the screen stays covered: while its player solves alone, and after they finish. It ends
 * at once when anybody starts, when a dropped cube leaves no time, or when that player gets ready.
 */
export function keepsScreen({ cover, solver, status, solved }: CoverState): boolean {
	if (!cover) return false;
	if (status[1] === 'TIMING' || status[2] === 'TIMING') return solver === cover;
	return solved && status[cover] !== 'PRIMING';
}

/** Width of the giant text in em, with a little air. A score keeps room for two digits. */
export function streamerWidthEm(text: string): number {
	const em = /^\d+$/.test(text) ? 0.6 * Math.max(text.length, 2) : timeWidthEm(text);
	return em + 0.15;
}
