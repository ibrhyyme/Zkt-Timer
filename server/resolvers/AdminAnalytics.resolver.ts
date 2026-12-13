import {Authorized, Query, Resolver} from 'type-graphql';
import {Role} from '../middlewares/auth';
import {getPrisma} from '../database';
import {AdminAnalytics} from '../schemas/AdminAnalytics.schema';
import {thisWeekBoundsIstanbul, dateToMinuteBucket} from '../util/calendar_window';
import {istanbulDayKey} from '../util/dashboard_windows';
import {buildRetention, cohortWeekKeys, deviceKind, RETENTION_OFFSETS, RETENTION_WEEKS, shapeDevices} from '../util/admin_analytics';

const DAY_MS = 24 * 60 * 60 * 1000;

// Istanbul wall clock of a heartbeat minute and of a `timestamp` column holding UTC
// (the growth report's conversion). date_trunc('week') starts on Monday.
const HEARTBEAT_WEEK = `date_trunc('week', to_timestamp(h.minute_bucket * 60) AT TIME ZONE 'Europe/Istanbul')`;

// Admin accounts are left out of every block: a handful of staff on the admin pages
// would only add noise to the members' numbers.
@Resolver()
export class AdminAnalyticsResolver {
	@Authorized([Role.ADMIN])
	@Query(() => AdminAnalytics)
	async adminAnalytics(): Promise<AdminAnalytics> {
		const prisma = getPrisma();
		const now = new Date();
		const {start: weekStart} = thisWeekBoundsIstanbul(now);
		const currentWeek = istanbulDayKey(new Date(weekStart.getTime() + DAY_MS / 2));
		const weeks = cohortWeekKeys(currentWeek, RETENTION_WEEKS);
		const since = new Date(weekStart.getTime() - (RETENTION_WEEKS - 1) * 7 * DAY_MS);
		const sinceBucket = dateToMinuteBucket(since);
		const bucket30 = dateToMinuteBucket(new Date(now.getTime() - 30 * DAY_MS));
		const bucket7 = dateToMinuteBucket(new Date(now.getTime() - 7 * DAY_MS));
		const offsets = [...RETENTION_OFFSETS];

		const [sizes, active, features, devices] = await Promise.all([
			prisma.$queryRawUnsafe<Array<{week: string; size: number}>>(
				`SELECT to_char(date_trunc('week', (created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul'), 'YYYY-MM-DD') AS week,
					COUNT(*)::int AS size
				FROM user_account
				WHERE created_at >= $1 AND admin = false
				GROUP BY 1`,
				since
			),
			// A member is active in a week with at least one heartbeat minute or one timer solve.
			prisma.$queryRawUnsafe<Array<{week: string; offset: number; count: number}>>(
				`WITH cohort AS (
					SELECT id, date_trunc('week', (created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul') AS cw
					FROM user_account
					WHERE created_at >= $1 AND admin = false
				),
				act AS (
					SELECT h.user_id, ${HEARTBEAT_WEEK} AS aw
					FROM user_activity_heartbeat h
					JOIN cohort c ON c.id = h.user_id
					WHERE h.minute_bucket >= $2
					UNION
					SELECT s.user_id, date_trunc('week', (s.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul') AS aw
					FROM solve s
					JOIN cohort c ON c.id = s.user_id
					WHERE s.created_at >= $1 AND (s.trainer_name IS NULL OR s.trainer_name = '')
				)
				SELECT to_char(c.cw, 'YYYY-MM-DD') AS week,
					((a.aw::date - c.cw::date) / 7)::int AS "offset",
					COUNT(DISTINCT c.id)::int AS count
				FROM cohort c
				JOIN act a ON a.user_id = c.id
				WHERE ((a.aw::date - c.cw::date) / 7) = ANY($3::int[])
				GROUP BY 1, 2`,
				since,
				sinceBucket,
				offsets
			),
			// A heartbeat from a client older than page tracking has no path; it is "other".
			prisma.$queryRaw<Array<{category: string; minutes_7: number; members_7: number; minutes_30: number; members_30: number}>>`
				SELECT COALESCE(h.path, 'other') AS category,
					(COUNT(*) FILTER (WHERE h.minute_bucket >= ${bucket7}))::int AS minutes_7,
					(COUNT(DISTINCT h.user_id) FILTER (WHERE h.minute_bucket >= ${bucket7}))::int AS members_7,
					COUNT(*)::int AS minutes_30,
					COUNT(DISTINCT h.user_id)::int AS members_30
				FROM user_activity_heartbeat h
				JOIN user_account u ON u.id = h.user_id AND u.admin = false
				WHERE h.minute_bucket >= ${bucket30}
				GROUP BY 1
			`,
			// One row per member active in the last 30 days; deviceKind() classifies them.
			prisma.$queryRaw<Array<{last_platform: string | null; platforms_seen: string[] | null}>>`
				SELECT u.last_platform, u.platforms_seen
				FROM user_account u
				WHERE u.admin = false
					AND EXISTS (SELECT 1 FROM user_activity_heartbeat h WHERE h.user_id = u.id AND h.minute_bucket >= ${bucket30})
			`,
		]);

		return {
			retention: buildRetention(weeks, sizes, active, currentWeek),
			features: features
				.filter((f) => f.minutes_30 > 0)
				.sort((a, b) => b.minutes_30 - a.minutes_30),
			devices: shapeDevices(devices.map((d) => ({kind: deviceKind(d.last_platform, d.platforms_seen), count: 1}))),
		};
	}
}
