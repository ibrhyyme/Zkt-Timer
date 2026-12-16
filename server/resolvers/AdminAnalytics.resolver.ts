import {Authorized, Query, Resolver} from 'type-graphql';
import {Role} from '../middlewares/auth';
import {getPrisma} from '../database';
import {AdminAnalytics, AdminVisitorStats} from '../schemas/AdminAnalytics.schema';
import {thisWeekBoundsIstanbul, dateToMinuteBucket} from '../util/calendar_window';
import {istanbulDayKey, recentIstanbulDays} from '../util/dashboard_windows';
import {buildRetention, cohortWeekKeys, deviceKind, RETENTION_OFFSETS, RETENTION_WEEKS, shapeDevices} from '../util/admin_analytics';

const DAY_MS = 24 * 60 * 60 * 1000;

// Istanbul wall clock of a heartbeat minute and of a `timestamp` column holding UTC
// (the growth report's conversion). date_trunc('week') starts on Monday.
const HEARTBEAT_WEEK = `date_trunc('week', to_timestamp(h.minute_bucket * 60) AT TIME ZONE 'Europe/Istanbul')`;

// Devices that used the app without an account on at least one day of the window. `joined`
// looks at the same window: any of those days carrying an account.
async function visitorStats(days: number, now: Date): Promise<AdminVisitorStats> {
	const prisma = getPrisma();
	const from = recentIstanbulDays(days, now).keys[0];
	const [totals, pages] = await Promise.all([
		prisma.$queryRaw<Array<Omit<AdminVisitorStats, 'days' | 'pages'>>>`
			SELECT COUNT(*)::int AS devices,
				(COUNT(*) FILTER (WHERE d.solves >= 1))::int AS solved_1,
				(COUNT(*) FILTER (WHERE d.solves >= 5))::int AS solved_5,
				(COUNT(*) FILTER (WHERE d.solves >= 20))::int AS solved_20,
				(COUNT(*) FILTER (WHERE d.days > 1))::int AS returned,
				(COUNT(*) FILTER (WHERE d.opened_signup))::int AS opened_signup,
				(COUNT(*) FILTER (WHERE d.joined))::int AS joined
			FROM (
				SELECT SUM(v.solves) AS solves, COUNT(*) AS days,
					bool_or(v.opened_signup) AS opened_signup, bool_or(v.user_id IS NOT NULL) AS joined
				FROM daily_visitor v
				LEFT JOIN user_account u ON u.id = v.user_id
				WHERE v.day >= ${from}::date
				GROUP BY v.visitor_id
				HAVING bool_or(cardinality(v.pages) > 0 OR v.opened_signup) AND NOT bool_or(COALESCE(u.admin, false))
			) d
		`,
		prisma.$queryRaw<Array<{category: string; count: number}>>`
			SELECT p AS category, COUNT(DISTINCT v.visitor_id)::int AS count
			FROM daily_visitor v
			CROSS JOIN LATERAL unnest(v.pages) AS p
			WHERE v.day >= ${from}::date
				AND NOT EXISTS (
					SELECT 1 FROM daily_visitor a JOIN user_account u ON u.id = a.user_id AND u.admin
					WHERE a.visitor_id = v.visitor_id AND a.day >= ${from}::date
				)
			GROUP BY 1
			ORDER BY 2 DESC, 1
		`,
	]);
	return {days, ...totals[0], pages};
}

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

		const [sizes, active, features, devices, visitors] = await Promise.all([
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
			Promise.all([visitorStats(7, now), visitorStats(30, now)]),
		]);

		return {
			retention: buildRetention(weeks, sizes, active, currentWeek),
			features: features
				.filter((f) => f.minutes_30 > 0)
				.sort((a, b) => b.minutes_30 - a.minutes_30),
			devices: shapeDevices(devices.map((d) => ({kind: deviceKind(d.last_platform, d.platforms_seen), count: 1}))),
			visitors,
		};
	}
}
