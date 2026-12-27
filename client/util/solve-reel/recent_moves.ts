/**
 * The moves of the smart cube solves made since the app was opened, so any member can make a
 * video of them (product decision). A Basic member's moves are kept nowhere else: this list is
 * never written to the device or sent, and is gone when the app closes.
 */

/** About 3 KB a solve; the oldest goes first. */
const LIMIT = 50;

export interface RecentMoves {
	/** Compact `smart_turns` text, 0 the timer's start. */
	turns: string;
	/** Compact `smart_gyro` text on the same clock; null without a gyro. */
	gyro: string | null;
}

const kept = new Map<string, RecentMoves>();

export function keepRecentMoves(solveId: string, turns: string | null, gyro: string | null): void {
	if (!turns) return;
	kept.delete(solveId);
	kept.set(solveId, {turns, gyro});
	if (kept.size > LIMIT) kept.delete(kept.keys().next().value);
}

export function recentMoves(solveId: string): RecentMoves | null {
	return kept.get(solveId) ?? null;
}
