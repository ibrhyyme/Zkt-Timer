import {Prisma} from '@prisma/client';
import {getPrisma} from '../database';
import {istanbulDayStart} from '../util/calendar_window';
import {nextDayKey, periodRange} from '../../shared/util/report_period';
import {puzzleOfBucket} from '../../shared/cube_puzzle';

/** The list is exactly this long (owner, 2026-12-31). */
export const TOP_SOLVER_LIMIT = 10;

const HOUR_MS = 60 * 60 * 1000;

/**
 * Seconds nobody solves the whole puzzle in, a little under each world record. A shorter
 * time is a stray or repeated press.
 */
const FASTEST_S: Record<string, number> = {
	'333': 2.5,
	'444': 13,
	'555': 27,
	'666': 52,
	'777': 85,
	minx: 19,
	sq1: 3,
	clock: 1.2,
	pyram: 0.5,
	skewb: 0.5,
	fto: 5,
};
/** 2x2, custom puzzles, and the quick steps below. */
const FASTEST_OTHER_S = 0.3;
/** Scramble subsets (client/util/cubes/scramble_subsets.ts) that leave one quick step to do. */
const QUICK_STEPS = new Set([
	...['pll', 'oll', 'lsll2', 'll', 'zbll', 'coll', 'cll', 'ell', '2gll', 'zzll', 'zbls', 'eols', 'wvls', 'vls', 'ttll'],
	...['cmll', 'lse', 'lsemu', 'mt3qb', 'mteole', 'mttdr', 'mt6cp', 'mtcdrll', 'mtl5ep'],
	...['444ll', '444ell', 'sqrcsp', 'sq1pll', 'ftol3t', 'ftol4t', 'ftotcp', 'ftoedge', 'ftocent', 'ftocorn'],
]);
/** Subsets that leave a long part of the solve, but not all of it. */
const LONG_STEPS = new Set([
	...['sbrx', '4edge', '444edo', '444cto', '444ctud', '444ud3c', '444l8e', '444ctrl', '444rlda', '444rlca'],
	...['5edge', '6edge', '7edge', 'minx2g', 'mgms2l'],
]);
const FASTEST_LONG_STEP_S = 2.5;

/** The shortest believable time in a timer bucket. A subset not named above is a whole solve. */
export function fastestSeconds(cubeType: string | null, subset: string | null): number {
	if (subset && QUICK_STEPS.has(subset)) return FASTEST_OTHER_S;
	if (subset && LONG_STEPS.has(subset)) return FASTEST_LONG_STEP_S;
	return FASTEST_S[puzzleOfBucket(cubeType, subset) ?? ''] ?? FASTEST_OTHER_S;
}

/** Seconds a cube needs between two solves to be scrambled again. The virtual cube scrambles itself. */
const RESCRAMBLE_S = 4;

export interface WeeklyTopSolver {
	user_id: string;
	solve_count: number;
	/** The week's other timer solves: imported, DNF, too fast, or too close to the one before. */
	skipped_count: number;
	/** Seconds spent on the counted solves. */
	solve_seconds: number;
	last_solve_at: Date;
}

/** The Istanbul week that holds the day (YYYY-MM-DD), Monday 00:00 to the next one: the dashboard's week. */
export function topSolverWeek(dayKey: string): {start: Date; end: Date} {
	const {from, to} = periodRange('week', dayKey);
	return {start: istanbulDayStart(from), end: istanbulDayStart(nextDayKey(to))};
}

/**
 * The members with the most real solves of the week. A solve counts when it was timed in
 * the app (an import is stored as bulk), finished in that week after signing up, is not a
 * DNF, took a humanly possible time, and left time to scramble after the plausible solve
 * before it.
 */
export async function findWeeklyTopSolvers(
	dayKey: string,
	hidePro: boolean
): Promise<WeeklyTopSolver[]> {
	const {start, end} = topSolverWeek(dayKey);
	const startMs = BigInt(start.getTime());
	// A device clock may run a little ahead; days ahead is not this week.
	const endMs = BigInt(Math.min(end.getTime(), Date.now() + HOUR_MS));
	// created_at columns hold UTC without a zone.
	const arrivedFrom = new Date(start.getTime() - HOUR_MS).toISOString().replace('T', ' ').replace('Z', '');
	const offeredFrom = end.toISOString().replace('T', ' ').replace('Z', '');
	const tierFilter = hidePro ? Prisma.sql`AND NOT (u.is_pro OR u.is_premium)` : Prisma.empty;

	const inWeek = Prisma.sql`(s.trainer_name IS NULL OR s.trainer_name = '')
		AND s.created_at >= ${arrivedFrom}::timestamp
		AND s.ended_at >= ${startMs}::bigint AND s.ended_at < ${endMs}::bigint`;

	const buckets = await getPrisma().$queryRaw<Array<{cube_type: string; subset: string}>>`
		SELECT DISTINCT COALESCE(s.cube_type, '') AS cube_type, COALESCE(s.scramble_subset, '') AS subset
		FROM solve s
		WHERE ${inWeek}
	`;

	return getPrisma().$queryRaw<WeeklyTopSolver[]>`
		WITH limits AS (
			SELECT * FROM unnest(
				${buckets.map((b) => b.cube_type)}::text[],
				${buckets.map((b) => b.subset)}::text[],
				${buckets.map((b) => fastestSeconds(b.cube_type, b.subset))}::float8[]
			) AS l(cube_type, subset, fastest)
		),
		done AS (
			SELECT s.id, s.user_id, s.started_at, s.ended_at, s.is_virtual_cube,
				COALESCE(s.raw_time, s.time) AS seconds,
				(NOT s.bulk AND s.from_timer AND NOT s.dnf AND s.started_at IS NOT NULL
					AND COALESCE(s.raw_time, s.time) >= l.fastest) AS plausible
			FROM solve s
			JOIN user_account m ON m.id = s.user_id
			JOIN limits l ON l.cube_type = COALESCE(s.cube_type, '') AND l.subset = COALESCE(s.scramble_subset, '')
			WHERE ${inWeek}
				AND s.ended_at >= extract(epoch FROM m.created_at) * 1000
				AND NOT m.admin
		),
		spaced AS (
			SELECT done.*,
				started_at - lag(ended_at) OVER (PARTITION BY user_id, plausible ORDER BY ended_at, id) AS gap_ms
			FROM done
		),
		checked AS (
			SELECT spaced.*,
				(plausible AND (gap_ms IS NULL
					OR gap_ms >= CASE WHEN is_virtual_cube THEN 0 ELSE ${RESCRAMBLE_S * 1000}::int END)) AS counted
			FROM spaced
		),
		totals AS (
			SELECT user_id,
				(COUNT(*) FILTER (WHERE counted))::int AS solve_count,
				(COUNT(*) FILTER (WHERE NOT counted))::int AS skipped_count,
				COALESCE(SUM(seconds) FILTER (WHERE counted), 0)::float8 AS solve_seconds,
				to_timestamp((MAX(ended_at) FILTER (WHERE counted)) / 1000.0) AS last_solve_at
			FROM checked
			GROUP BY user_id
		)
		-- Whoever got the offer since the week closed keeps their place, also once Pro is given
		-- and when a late offline sync moves others above them: ten places, ten gifts.
		-- An offer from before that is spent: the place goes to someone new (owner, 2026-12-31).
		SELECT user_id, solve_count, skipped_count, solve_seconds, last_solve_at
		FROM (
			SELECT t.*, COALESCE(u.pro_gift_offered_at >= ${offeredFrom}::timestamp, false) AS offered
			FROM totals t
			JOIN user_account u ON u.id = t.user_id
			WHERE t.solve_count > 0
				AND u.regular_solver_hidden_at IS NULL
				AND (u.pro_gift_offered_at >= ${offeredFrom}::timestamp OR (u.pro_gift_offered_at IS NULL ${tierFilter}))
			ORDER BY offered DESC, t.solve_count DESC, t.solve_seconds DESC, t.user_id
			LIMIT ${TOP_SOLVER_LIMIT}::int
		) ten
		ORDER BY solve_count DESC, solve_seconds DESC, user_id
	`;
}
