import {Arg, Authorized, Ctx, Mutation, Query, Resolver} from 'type-graphql';
import {GraphQLContext} from '../@types/interfaces/server.interface';
import {Role} from '../middlewares/auth';
import {getPrisma} from '../database';
import {
	ActiveUserRow,
	ActivityHeartbeatResult,
	AdminActiveUsersResult,
	UserDailyActivityResult,
	UserPageActivityRow,
} from '../schemas/Activity.schema';
import {logger} from '../services/logger';
import {maybeSendWelcomeMessage} from '../services/welcome_message';
import {countClientSession} from '../models/client_crash';
import {normalizeActivityPath} from '../../shared/util/activity_path';
import {
	todayBoundsIstanbul,
	thisWeekBoundsIstanbul,
	thisMonthBoundsIstanbul,
	monthBoundsIstanbul,
	parseMonthYear,
	dateToMinuteBucket,
} from '../util/calendar_window';

const MINUTE_MS = 60 * 1000;

// How many users the active-users table lists. The totals beside it are counted
// over the whole window, so a busier month says so instead of silently stopping
// at this number.
const ROW_LIMIT = 500;

/** Device types the heartbeat may report; anything else is ignored. */
const HEARTBEAT_PLATFORMS = ['web', 'android', 'ios'];

function currentMinuteBucket(): bigint {
	return BigInt(Math.floor(Date.now() / MINUTE_MS));
}

async function listAvailableMonths(): Promise<string[]> {
	const rows: Array<{ym: string}> = await getPrisma().$queryRawUnsafe(
		`SELECT DISTINCT to_char(to_timestamp(minute_bucket * 60) AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM') AS ym
		 FROM user_activity_heartbeat
		 ORDER BY ym DESC
		 LIMIT 6`
	);
	return rows.map((r) => r.ym).filter(Boolean);
}

@Resolver()
export class ActivityResolver {
	@Authorized([Role.LOGGED_IN])
	@Mutation(() => ActivityHeartbeatResult)
	async recordActivityHeartbeat(
		@Arg('path', {nullable: true}) path: string | undefined,
		@Ctx() context: GraphQLContext,
		// Absent from clients older than the device tracking; they keep working.
		@Arg('platform', {nullable: true}) platform?: string,
		// First heartbeat of a page load: counts one session for the crash-free rate.
		@Arg('sessionStart', {nullable: true}) sessionStart?: boolean,
	): Promise<ActivityHeartbeatResult> {
		const userId = context.user.id;
		const bucket = currentMinuteBucket();
		// Normalize server-side so a tampered client cannot bloat the category set.
		const category = path ? normalizeActivityPath(path) : null;

		try {
			// Atomic insert — ON CONFLICT avoids the race where two concurrent
			// heartbeats for the same (user_id, minute_bucket) both pass Prisma's
			// non-atomic upsert SELECT and then collide on INSERT. DO UPDATE keeps
			// the latest page; COALESCE guards against a null path overwriting one.
			await getPrisma().$executeRaw`
				INSERT INTO user_activity_heartbeat (id, user_id, minute_bucket, path, created_at)
				VALUES (gen_random_uuid(), ${userId}, ${bucket}, ${category}, now())
				ON CONFLICT (user_id, minute_bucket)
				DO UPDATE SET path = COALESCE(EXCLUDED.path, user_activity_heartbeat.path)
			`;
		} catch (e) {
			logger.error('[Heartbeat] upsert failed', {userId, error: (e as any)?.message});
		}

		if (platform && HEARTBEAT_PLATFORMS.includes(platform)) {
			try {
				// The WHERE clause makes the steady state (same device every minute) a
				// primary-key read with no row write.
				await getPrisma().$executeRaw`
					UPDATE user_account
					SET last_platform = ${platform},
						platforms_seen = CASE WHEN ${platform} = ANY(platforms_seen) THEN platforms_seen
							ELSE array_append(platforms_seen, ${platform}::text) END
					WHERE id = ${userId}
						AND (last_platform IS DISTINCT FROM ${platform} OR NOT (${platform} = ANY(platforms_seen)))
				`;
			} catch (e) {
				logger.error('[Heartbeat] platform update failed', {userId, error: (e as any)?.message});
			}
		}

		if (sessionStart) {
			countClientSession(1, 0).catch((e) =>
				logger.error('[Heartbeat] session count failed', {userId, error: (e as any)?.message})
			);
		}

		// Returns at once for everyone but a member in their first days who has not had it.
		void maybeSendWelcomeMessage(context.user);

		return {success: true};
	}

	@Authorized([Role.ADMIN])
	@Query(() => UserDailyActivityResult)
	async adminUserDailyActivity(@Arg('userId') userId: string): Promise<UserDailyActivityResult> {
		const {start, end} = todayBoundsIstanbul();
		const sinceBucket = dateToMinuteBucket(start);
		const untilBucket = dateToMinuteBucket(end);

		const grouped = await getPrisma().userActivityHeartbeat.groupBy({
			by: ['path'],
			where: {
				user_id: userId,
				minute_bucket: {gte: sinceBucket, lt: untilBucket},
				path: {not: null},
			},
			_count: {minute_bucket: true},
			orderBy: {_count: {minute_bucket: 'desc'}},
		});

		const rows: UserPageActivityRow[] = grouped.map((g) => ({
			path: g.path as string,
			minutes: g._count.minute_bucket,
		}));
		const total_minutes = rows.reduce((sum, r) => sum + r.minutes, 0);

		return {rows, total_minutes};
	}

	@Authorized([Role.ADMIN])
	@Query(() => AdminActiveUsersResult)
	async adminActiveUsers(
		@Arg('period') period: string,
		@Arg('monthYear', {nullable: true}) monthYear?: string,
	): Promise<AdminActiveUsersResult> {
		let start: Date;
		let end: Date;

		if (period === 'day') {
			({start, end} = todayBoundsIstanbul());
		} else if (period === 'week') {
			({start, end} = thisWeekBoundsIstanbul());
		} else if (period === 'month') {
			if (monthYear) {
				const parsed = parseMonthYear(monthYear);
				if (parsed) {
					({start, end} = monthBoundsIstanbul(parsed.year, parsed.month));
				} else {
					({start, end} = thisMonthBoundsIstanbul());
				}
			} else {
				({start, end} = thisMonthBoundsIstanbul());
			}
		} else {
			({start, end} = todayBoundsIstanbul());
		}

		const sinceBucket = dateToMinuteBucket(start);
		const untilBucket = dateToMinuteBucket(end);

		const prisma = getPrisma();

		// The totals come from their own aggregate rather than from `grouped`, which
		// is capped at ROW_LIMIT. Counting the capped page reported exactly the cap
		// for every window that reached it - every month read "200 active users".
		// One row per (user_id, minute_bucket) is guaranteed by the unique index, so
		// COUNT(*) is the minute total.
		const [grouped, totals] = await Promise.all([
			prisma.userActivityHeartbeat.groupBy({
				by: ['user_id'],
				where: {minute_bucket: {gte: sinceBucket, lt: untilBucket}},
				_count: {minute_bucket: true},
				orderBy: {_count: {minute_bucket: 'desc'}},
				take: ROW_LIMIT,
			}),
			prisma.$queryRaw<Array<{users: bigint; minutes: bigint}>>`
				SELECT COUNT(DISTINCT user_id) AS users, COUNT(*) AS minutes
				FROM user_activity_heartbeat
				WHERE minute_bucket >= ${sinceBucket} AND minute_bucket < ${untilBucket}
			`,
		]);

		const total_active_users = Number(totals[0]?.users ?? 0);
		const total_active_minutes = Number(totals[0]?.minutes ?? 0);

		const available_months = period === 'month' ? await listAvailableMonths() : [];

		if (grouped.length === 0) {
			return {rows: [], total_active_users, total_active_minutes, available_months};
		}

		const userIds = grouped.map((g) => g.user_id);
		const users = await prisma.userAccount.findMany({
			where: {id: {in: userIds}},
			select: {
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
				profile: {
					include: {pfp_image: true},
				},
				integrations: {select: {id: true, service_name: true, wca_id: true}},
			},
		});

		const userMap = new Map(users.map((u) => [u.id, u]));

		const rows: ActiveUserRow[] = grouped
			.map((g): ActiveUserRow | null => {
				const user = userMap.get(g.user_id);
				if (!user) return null;
				return {
					user: user as any,
					active_minutes: g._count.minute_bucket,
					last_seen_at: user.last_seen_at ?? undefined,
				};
			})
			.filter((r): r is ActiveUserRow => r !== null);

		return {rows, total_active_users, total_active_minutes, available_months};
	}
}
