import {Prisma} from '@prisma/client';
import {Arg, Authorized, Query, Resolver} from 'type-graphql';
import {Role} from '../middlewares/auth';
import {getPrisma} from '../database';
import GraphQLError from '../util/graphql_error';
import {ErrorCode} from '../constants/errors';
import {AdminActivityReport, AdminTopSolvers} from '../schemas/AdminActivityReport.schema';
import {dateToMinuteBucket, istanbulDayStart} from '../util/calendar_window';
import {lastRolledDay} from '../services/activity_rollup';
import {isDayKey, isReportPeriod, nextDayKey, periodRange} from '../../shared/util/report_period';

const MEMBER_LIMIT = 200;
const SOLVER_LIMIT = 100;

// Timer solves only, the dashboard's filter.
const TIMER_SOLVE = Prisma.sql`(s.trainer_name IS NULL OR s.trainer_name = '')`;

// The user fields a row needs: avatar, name, tier. Nothing private.
const ROW_USER_SELECT = {
	id: true,
	username: true,
	admin: true,
	mod: true,
	verified: true,
	is_pro: true,
	is_premium: true,
	banned_forever: true,
	banned_until: true,
	created_at: true,
	last_seen_at: true,
	profile: {include: {pfp_image: true}},
	integrations: {select: {id: true, service_name: true, wca_id: true}},
} as const;

/** `created_at` columns are `timestamp` holding UTC: compare them with UTC wall time. */
function utcTimestamp(d: Date): string {
	return d.toISOString().replace('T', ' ').replace('Z', '');
}

/** The instants an inclusive day range covers: [start, end). */
function rangeInstants(from: string, to: string): {start: Date; end: Date} {
	return {start: istanbulDayStart(from), end: istanbulDayStart(nextDayKey(to))};
}

async function usersById(ids: string[]) {
	if (ids.length === 0) return new Map<string, any>();
	const users = await getPrisma().userAccount.findMany({where: {id: {in: ids}}, select: ROW_USER_SELECT});
	return new Map(users.map((u) => [u.id, u]));
}

/**
 * Active minutes per member per day over an inclusive range. Finished days come from the
 * rollup (kept for good), the days after the last rolled one from heartbeats (today, and
 * yesterday until the 00:05 run).
 */
function memberDays(from: string, to: string, lastRolled: string | null, end: Date): Prisma.Sql {
	const rolledTo = lastRolled && lastRolled < to ? lastRolled : to;
	const liveFrom = lastRolled && lastRolled >= from ? nextDayKey(lastRolled) : from;
	return Prisma.sql`
		member_days AS (
			SELECT day, user_id, minutes FROM user_daily_activity
			WHERE ${lastRolled !== null} AND day >= ${from}::date AND day <= ${rolledTo}::date
			UNION ALL
			SELECT (to_timestamp(minute_bucket * 60) AT TIME ZONE 'Europe/Istanbul')::date, user_id, COUNT(*)::int
			FROM user_activity_heartbeat
			WHERE minute_bucket >= ${dateToMinuteBucket(istanbulDayStart(liveFrom))}
				AND minute_bucket < ${dateToMinuteBucket(end)}
			GROUP BY 1, 2
		)
	`;
}

@Resolver()
export class AdminActivityReportResolver {
	/**
	 * Everything the dashboard's activity cards say, for any past day, week, month or
	 * year: distinct members and anonymous devices, members' active time, timer solves,
	 * sign-ups, the period's days (or months) and its members by active time. Members
	 * as on the cards: heartbeats, admins included. Anonymous devices: a device with
	 * a daily_visitor row in the period and none carrying an account (the cards' rule),
	 * so a bucket's count is per bucket and the period total is not their sum.
	 */
	@Authorized([Role.ADMIN])
	@Query(() => AdminActivityReport)
	async adminActivityReport(@Arg('period') period: string, @Arg('date') date: string): Promise<AdminActivityReport> {
		if (!isReportPeriod(period) || !isDayKey(date)) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Invalid period or date');
		}
		const prisma = getPrisma();
		const {from, to} = periodRange(period, date);
		const {start, end} = rangeInstants(from, to);
		const lastRolled = await lastRolledDay();
		const members = memberDays(from, to, lastRolled, end);
		const fmt = period === 'year' ? 'YYYY-MM' : 'YYYY-MM-DD';
		const startTs = utcTimestamp(start);
		const endTs = utcTimestamp(end);

		const [memberTotals, memberBuckets, anonTotal, anonBuckets, solveBuckets, signupBuckets, topMembers, anonSince] =
			await Promise.all([
				prisma.$queryRaw<Array<{members: number; minutes: number}>>`
					WITH ${members}
					SELECT COUNT(DISTINCT user_id)::int AS members, COALESCE(SUM(minutes), 0)::int AS minutes FROM member_days
				`,
				prisma.$queryRaw<Array<{key: string; members: number; minutes: number}>>`
					WITH ${members}
					SELECT to_char(day, ${fmt}) AS key, COUNT(DISTINCT user_id)::int AS members, SUM(minutes)::int AS minutes
					FROM member_days GROUP BY 1
				`,
				prisma.$queryRaw<Array<{anon: number}>>`
					SELECT COUNT(*)::int AS anon FROM (
						SELECT visitor_id FROM daily_visitor
						WHERE day >= ${from}::date AND day <= ${to}::date
						GROUP BY visitor_id HAVING bool_and(user_id IS NULL)
					) v
				`,
				prisma.$queryRaw<Array<{key: string; anon: number}>>`
					SELECT key, COUNT(*)::int AS anon FROM (
						SELECT to_char(day, ${fmt}) AS key, visitor_id FROM daily_visitor
						WHERE day >= ${from}::date AND day <= ${to}::date
						GROUP BY 1, 2 HAVING bool_and(user_id IS NULL)
					) v
					GROUP BY key
				`,
				prisma.$queryRaw<Array<{key: string; count: number}>>`
					SELECT to_char((s.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul', ${fmt}) AS key, COUNT(*)::int AS count
					FROM solve s
					WHERE ${TIMER_SOLVE} AND s.created_at >= ${startTs}::timestamp AND s.created_at < ${endTs}::timestamp
					GROUP BY 1
				`,
				prisma.$queryRaw<Array<{key: string; count: number}>>`
					SELECT to_char((u.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul', ${fmt}) AS key, COUNT(*)::int AS count
					FROM user_account u
					WHERE u.created_at >= ${startTs}::timestamp AND u.created_at < ${endTs}::timestamp
					GROUP BY 1
				`,
				prisma.$queryRaw<Array<{user_id: string; minutes: number; days: number}>>`
					WITH ${members}
					SELECT user_id, SUM(minutes)::int AS minutes, COUNT(DISTINCT day)::int AS days
					FROM member_days GROUP BY user_id
					ORDER BY minutes DESC, user_id
					LIMIT ${MEMBER_LIMIT}::int
				`,
				prisma.$queryRaw<Array<{day: string | null}>>`SELECT to_char(MIN(day), 'YYYY-MM-DD') AS day FROM daily_visitor`,
			]);

		const keys = new Set<string>();
		const index = <T extends {key: string}>(rows: T[]) => {
			rows.forEach((r) => keys.add(r.key));
			return new Map(rows.map((r) => [r.key, r]));
		};
		const m = index(memberBuckets);
		const a = index(anonBuckets);
		const sv = index(solveBuckets);
		const sg = index(signupBuckets);
		const buckets =
			period === 'day'
				? []
				: [...keys].sort().map((key) => ({
						key,
						members: m.get(key)?.members ?? 0,
						anon: a.get(key)?.anon ?? 0,
						member_minutes: m.get(key)?.minutes ?? 0,
						solves: sv.get(key)?.count ?? 0,
						signups: sg.get(key)?.count ?? 0,
				  }));

		const users = await usersById(topMembers.map((r) => r.user_id));
		const top_members = topMembers
			.filter((r) => users.has(r.user_id))
			.map((r) => {
				const user = users.get(r.user_id);
				return {user, active_minutes: r.minutes, active_days: r.days, last_seen_at: user.last_seen_at ?? undefined};
			});

		return {
			period,
			from,
			to,
			members: memberTotals[0]?.members ?? 0,
			anon: anonTotal[0]?.anon ?? 0,
			member_minutes: memberTotals[0]?.minutes ?? 0,
			solves: solveBuckets.reduce((sum, r) => sum + r.count, 0),
			signups: signupBuckets.reduce((sum, r) => sum + r.count, 0),
			buckets,
			top_members,
			anon_since: anonSince[0]?.day ?? undefined,
		};
	}

	/**
	 * Who made the timer solves of a day range (both ends inclusive, Istanbul calendar),
	 * or of all time without one. A solve counts on the day it reached the server
	 * (created_at), as on the solve cards and in the growth report; `done_in_range`
	 * says how many were also done in the range (ended_at), so an import or a late
	 * sync of older solves shows as the difference.
	 */
	@Authorized([Role.ADMIN])
	@Query(() => AdminTopSolvers)
	async adminTopSolvers(
		@Arg('from', {nullable: true}) from?: string,
		@Arg('to', {nullable: true}) to?: string,
	): Promise<AdminTopSolvers> {
		const ranged = from != null || to != null;
		if (ranged && (!isDayKey(from) || !isDayKey(to) || from > to)) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Invalid range');
		}
		let window = Prisma.empty;
		let done = Prisma.sql`COUNT(*)`;
		if (ranged) {
			const {start, end} = rangeInstants(from as string, to as string);
			window = Prisma.sql`AND s.created_at >= ${utcTimestamp(start)}::timestamp AND s.created_at < ${utcTimestamp(end)}::timestamp`;
			const at = Prisma.sql`COALESCE(s.ended_at, (extract(epoch FROM s.created_at) * 1000)::bigint)`;
			done = Prisma.sql`COUNT(*) FILTER (WHERE ${at} >= ${BigInt(start.getTime())}::bigint AND ${at} < ${BigInt(end.getTime())}::bigint)`;
		}

		const prisma = getPrisma();
		const [rows, totals] = await Promise.all([
			prisma.$queryRaw<Array<{user_id: string; solves: number; done: number}>>`
				SELECT s.user_id, COUNT(*)::int AS solves, (${done})::int AS done
				FROM solve s
				WHERE ${TIMER_SOLVE} ${window}
				GROUP BY s.user_id
				ORDER BY solves DESC, s.user_id
				LIMIT ${SOLVER_LIMIT}::int
			`,
			prisma.$queryRaw<Array<{solvers: number; solves: number}>>`
				SELECT COUNT(DISTINCT s.user_id)::int AS solvers, COUNT(*)::int AS solves
				FROM solve s
				WHERE ${TIMER_SOLVE} ${window}
			`,
		]);

		const users = await usersById(rows.map((r) => r.user_id));
		return {
			rows: rows
				.filter((r) => users.has(r.user_id))
				.map((r) => ({user: users.get(r.user_id), solves: r.solves, done_in_range: r.done})),
			total_solvers: totals[0]?.solvers ?? 0,
			total_solves: totals[0]?.solves ?? 0,
		};
	}
}
