import { decodeStepSummary, SummaryStepRow } from '../../../../shared/util/solve/step_summary';

interface StepSource {
	solve_method_steps?: unknown[] | null;
	step_summary?: string | null;
}

// Decoded summaries, keyed by the summary itself (one per solve, so no stale entry can be
// read for a changed solve). The readers that average over a whole history (Phase Analysis,
// the stats page) decode every smart solve on each draw: about 0.1 s for 25k on a desktop,
// several times that on a phone, after every solve. Bounded to a history that size; it lives
// in memory only and is never part of a save. Measured in WebKit (Mert-shaped account, smart
// cube stats tab, 2026-12-18): steady memory the same with or without it (within the ~50 MB
// noise), peak ~80 MB lower, 25k decodes instead of 75k. /timer decodes none at launch.
const CACHE_LIMIT = 30000;
const decoded = new Map<string, SummaryStepRow[]>();

function decodeCached(summary: string): SummaryStepRow[] {
	const hit = decoded.get(summary);
	if (hit) return hit;
	const rows = decodeStepSummary(summary);
	if (decoded.size >= CACHE_LIMIT) decoded.delete(decoded.keys().next().value);
	decoded.set(summary, rows);
	return rows;
}

/**
 * A solve's step rows as every reader takes them: the full rows while the device still holds
 * them (a recent solve, or a card filled from the server), else the ones its light summary
 * stands for (shared/util/solve/step_summary.ts). Readers never look at either field
 * directly, so a row trimmed to its summary reads the same. The rows are shared: read only.
 */
export function solveStepRows<T = SummaryStepRow>(solve: StepSource | null | undefined): T[] {
	if (!solve) return [];
	const full = solve.solve_method_steps;
	if (Array.isArray(full) && full.length) return full as T[];
	const summary = solve.step_summary;
	return (summary ? decodeCached(summary) : []) as unknown as T[];
}
