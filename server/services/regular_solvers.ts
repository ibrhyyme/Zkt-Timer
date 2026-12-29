import {Prisma} from '@prisma/client';
import {getPrisma} from '../database';
import {countryClocks, OffsetSpan} from '../util/country_time_zones';
import {currentStreak} from '../util/solve_streak';

/** The bar for the Pro gift (owner, 2026-12-29): this many days in a row, not one missed. */
export const REGULAR_SOLVER_MIN_DAYS = 15;
/** How far back a streak is counted; a longer one shows as this many days. */
export const REGULAR_SOLVER_WINDOW_DAYS = 365;
/** Read first for everyone: most streaks end inside it, and a year of solves is slow to read. */
const FIRST_LOOK_DAYS = 40;
const LIST_LIMIT = 300;

const DAY_MS = 24 * 60 * 60 * 1000;

interface Candidate {
	user_id: string;
	country: string | null;
}

export interface RegularSolver {
	user_id: string;
	/** Days in a row with a solve, up to today or yesterday. */
	streak_days: number;
	/** Solves inside that streak. */
	solve_count: number;
	last_solve_at: Date;
}

// Timer solves only, the same filter as the dashboard's solve counters.
const TIMER_SOLVE = Prisma.sql`(s.trainer_name IS NULL OR s.trainer_name = '')`;

// When the solve was done. created_at columns hold UTC without a zone.
const SOLVED_AT = Prisma.sql`COALESCE(to_timestamp(s.ended_at / 1000.0), s.created_at AT TIME ZONE 'UTC')`;

/**
 * The gift offer was sent and the admin deleted it later, alone or with the whole chat:
 * the member lost their turn (owner, 2026-12-29). The offer is the first admin message to
 * the member after pro_gift_offered_at, which is set right before it is sent
 * (Messaging.resolver adminSendProGiftOffer).
 */
const OFFER_DELETED = Prisma.sql`(u.pro_gift_offered_at IS NOT NULL AND EXISTS (
	SELECT 1
	FROM (
		SELECT o.conversation_id, o.sender_id, o.created_at, o.deleted_at
		FROM conversation_participant theirs
		JOIN message o ON o.conversation_id = theirs.conversation_id
		JOIN user_account a ON a.id = o.sender_id AND a.admin
		WHERE theirs.user_id = u.id
			AND o.created_at BETWEEN u.pro_gift_offered_at AND u.pro_gift_offered_at + interval '1 minute'
		ORDER BY o.created_at
		LIMIT 1
	) offer
	JOIN conversation_participant mine
		ON mine.conversation_id = offer.conversation_id AND mine.user_id = offer.sender_id
	WHERE offer.deleted_at IS NOT NULL OR mine.cleared_at >= offer.created_at
))`;

/**
 * Members who could have a long enough streak, found without knowing their time zone: a
 * solve in the last two days, and in the 17 days a streak of 15 can touch, solves on at
 * least 8 UTC dates (two neighbouring local days can fall on one UTC date).
 */
async function candidates(hidePro: boolean): Promise<Candidate[]> {
	const tierFilter = hidePro ? Prisma.sql`AND NOT (u.is_pro OR u.is_premium)` : Prisma.empty;
	return getPrisma().$queryRaw`
		SELECT u.id AS user_id, u.join_country AS country
		FROM (
			SELECT s.user_id
			FROM solve s
			CROSS JOIN LATERAL (SELECT ${SOLVED_AT} AS at) t
			WHERE ${TIMER_SOLVE}
				AND s.created_at >= (now() AT TIME ZONE 'UTC') - interval '17 days'
				AND t.at >= now() - interval '17 days'
				AND t.at < now() + interval '1 hour'
			GROUP BY s.user_id
			HAVING COUNT(DISTINCT (t.at AT TIME ZONE 'UTC')::date) >= ${Math.ceil(REGULAR_SOLVER_MIN_DAYS / 2)}::int
				AND MAX(t.at) >= now() - interval '48 hours'
		) r
		JOIN user_account u ON u.id = r.user_id
		WHERE NOT u.admin AND u.regular_solver_hidden_at IS NULL AND NOT ${OFFER_DELETED} ${tierFilter}
	`;
}

/**
 * Each member's streak up to today or yesterday (today is not over yet), when it is at
 * least REGULAR_SOLVER_MIN_DAYS long. Longer than `windowDays` shows as `windowDays`.
 *
 * A day is a day on the member's own clock. Only their country is known, so in a country
 * with several clocks the one that gives the longest streak counts: their real one is
 * among them. A day is when the solve was done, and only solves done after signing up
 * count: older ones arrive with an import and their own dates.
 */
async function streaksOf(members: Candidate[], windowDays: number): Promise<RegularSolver[]> {
	if (members.length === 0) return [];
	const now = Date.now();
	const since = now - windowDays * DAY_MS;
	// One row a member: hundreds of thousands of rows are slow to hand over, their arrays are not.
	const rows = await getPrisma().$queryRaw<
		Array<{user_id: string; quarters: number[]; solves: number[]; last_at: Date}>
	>`
		SELECT q.user_id, array_agg(q.quarter) AS quarters, array_agg(q.solves) AS solves, MAX(q.last_at) AS last_at
		FROM (
			SELECT s.user_id, floor(extract(epoch FROM t.at) / 900)::int AS quarter, COUNT(*)::int AS solves,
				MAX(t.at) AS last_at
			FROM solve s
			JOIN user_account m ON m.id = s.user_id
			CROSS JOIN LATERAL (SELECT ${SOLVED_AT} AS at) t
			WHERE s.user_id = ANY(${members.map((m) => m.user_id)}::text[])
				AND ${TIMER_SOLVE}
				AND s.created_at >= (to_timestamp(${since / 1000}::float8) AT TIME ZONE 'UTC')
				AND t.at >= to_timestamp(${since / 1000}::float8)
				AND t.at >= (m.created_at AT TIME ZONE 'UTC')
				AND t.at < now() + interval '1 hour'
			GROUP BY 1, 2
		) q
		GROUP BY q.user_id
	`;

	const countryOf = new Map(members.map((m) => [m.user_id, m.country]));
	const clocksOf = new Map<string | null, OffsetSpan[][]>();
	const found: RegularSolver[] = [];
	for (const {user_id, quarters, solves, last_at} of rows) {
		const country = countryOf.get(user_id) ?? null;
		if (!clocksOf.has(country)) clocksOf.set(country, countryClocks(country, since, now + DAY_MS));
		const best = clocksOf
			.get(country)!
			.map((clock) => currentStreak(quarters, solves, clock, now))
			.reduce((a, b) => (b.days > a.days ? b : a));
		if (best.days < REGULAR_SOLVER_MIN_DAYS) continue;
		found.push({
			user_id,
			streak_days: Math.min(best.days, windowDays),
			solve_count: best.solves,
			last_solve_at: last_at,
		});
	}
	return found;
}

/**
 * Members who solved every single day for at least REGULAR_SOLVER_MIN_DAYS days, the
 * longest streak first, then the most solves in it.
 */
export async function findRegularSolvers(hidePro: boolean): Promise<RegularSolver[]> {
	const members = await candidates(hidePro);
	const found = await streaksOf(members, FIRST_LOOK_DAYS);
	// The first and last day of the window may be cut, so one day short can still be longer.
	const whole = new Set(found.filter((r) => r.streak_days >= FIRST_LOOK_DAYS - 1).map((r) => r.user_id));
	const longer = await streaksOf(
		members.filter((m) => whole.has(m.user_id)),
		REGULAR_SOLVER_WINDOW_DAYS
	);
	return [...found.filter((r) => !whole.has(r.user_id)), ...longer]
		.sort((a, b) => b.streak_days - a.streak_days || b.solve_count - a.solve_count)
		.slice(0, LIST_LIMIT);
}
