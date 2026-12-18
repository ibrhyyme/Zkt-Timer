import {Arg, Authorized, Ctx, Mutation, Query, Resolver} from 'type-graphql';
import {GraphQLContext} from '../@types/interfaces/server.interface';
import {Role} from '../middlewares/auth';
import {getPrisma} from '../database';
import {ActivityHeartbeatResult, UserDailyActivityResult, UserPageActivityRow} from '../schemas/Activity.schema';
import {logger} from '../services/logger';
import {maybeSendWelcomeMessage} from '../services/welcome_message';
import {countClientSession} from '../models/client_crash';
import {normalizeActivityPath} from '../../shared/util/activity_path';
import {todayBoundsIstanbul, dateToMinuteBucket} from '../util/calendar_window';

const MINUTE_MS = 60 * 1000;

/** Device types the heartbeat may report; anything else is ignored. */
const HEARTBEAT_PLATFORMS = ['web', 'android', 'ios'];

function currentMinuteBucket(): bigint {
	return BigInt(Math.floor(Date.now() / MINUTE_MS));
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
}
