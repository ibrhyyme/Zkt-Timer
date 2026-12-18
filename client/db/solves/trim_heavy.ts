import { encodeStepSummary } from '../../../shared/util/solve/step_summary';

/**
 * The newest solves keep their full step rows and move lists on the device: the timer's own
 * views of a solve just made, and the offline solve card, read them. Older ones keep only the
 * one-line step summary; their card fetches the rest from the server when it is opened.
 */
export const KEEP_FULL_NEWEST = 300;

const MOVE_FIELDS = ['smart_turns', 'smart_rotations', 'smart_gyro'] as const;

export interface TrimOptions {
	/** Ids the server is known to hold (mySolveIds of this launch). */
	onServer: Set<string>;
	/** Ids with a create or update still in the offline queue: their row is what will be sent. */
	pending: Set<string>;
	/**
	 * The server keeps this solve's moves. A virtual cube's always; a smart cube's only for an
	 * account that is Pro now (the device kept no moves while it was not, and the server drops
	 * a non-Pro account's smart cube moves, Pro switched off globally included).
	 */
	movesOnServer: (solve: any) => boolean;
	keepNewest?: number;
}

function hasRows(solve: any): boolean {
	return Array.isArray(solve.solve_method_steps) && solve.solve_method_steps.length > 0;
}

function hasMoves(solve: any): boolean {
	return MOVE_FIELDS.some((f) => solve[f] != null);
}

/**
 * Brings solves older than the newest few hundred down to their light row (solve-sync skill,
 * "Whole-database saves"): step rows become `step_summary`, move lists are dropped where the
 * server has them. Nothing is lost: the server holds both for every solve trimmed here, and the
 * summary is all any reader of many solves uses. Never for the anonymous database (no server
 * copy) or a solve the server does not hold yet. Returns how many rows changed.
 */
export function trimHeavyFields(collection: Collection<any>, opts: TrimOptions): number {
	const keepNewest = opts.keepNewest ?? KEEP_FULL_NEWEST;
	const heavy = collection.where((s) => hasRows(s) || hasMoves(s));
	if (heavy.length <= keepNewest && collection.count() <= keepNewest) return 0;

	const newest = new Set(
		collection
			.chain()
			.simplesort('started_at', {desc: true})
			.limit(keepNewest)
			.data()
			.map((s) => s.id)
	);

	let changed = 0;
	for (const solve of heavy) {
		if (newest.has(solve.id) || opts.pending.has(solve.id) || !opts.onServer.has(solve.id)) continue;
		let dirty = false;

		if (hasRows(solve)) {
			if (!solve.step_summary) solve.step_summary = encodeStepSummary(solve.solve_method_steps);
			// Rows the format cannot express (no usable step name) stay as they are.
			if (solve.step_summary) {
				delete solve.solve_method_steps;
				dirty = true;
			}
		}

		if (hasMoves(solve) && opts.movesOnServer(solve)) {
			for (const f of MOVE_FIELDS) delete solve[f];
			dirty = true;
		}

		if (dirty) {
			collection.update(solve);
			changed++;
		}
	}
	return changed;
}
