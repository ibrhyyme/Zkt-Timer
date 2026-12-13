import {getPrisma} from '../database';
import {AdminDashboardStats} from '../schemas/SiteConfig.schema';
import {getOnlineCounts} from './socket_util';
import {dateToMinuteBucket} from '../util/calendar_window';
import {dashboardWindows, fillDailySeries, recentIstanbulDays, TimeWindow} from '../util/dashboard_windows';

const SERIES_DAYS = 30;
const EXPIRING_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

// Timer solves only, the same filter as the growth report.
const TIMER_SOLVE = {OR: [{trainer_name: null}, {trainer_name: ''}]};

const range = (w: TimeWindow) => ({gte: w.start, lt: w.end});
const bucket = (d: Date) => dateToMinuteBucket(d);

export async function buildAdminDashboardStats(now: Date = new Date()): Promise<AdminDashboardStats> {
	const prisma = getPrisma();
	const w = dashboardWindows(now);
	const series = recentIstanbulDays(SERIES_DAYS, now);
	const expiringUntil = new Date(now.getTime() + EXPIRING_DAYS * DAY_MS);

	const [
		active,
		dailyRows,
		total_users,
		signups_today,
		signups_today_prev,
		signups_week,
		signups_week_prev,
		solves_today,
		solves_today_prev,
		solves_week,
		solves_week_prev,
		solves_total,
		pro_users_count,
		pro_paid_count,
		pro_expiring_count,
		pro_billing_issue_count,
		pending_reports_count,
		pending_support_tickets_count,
		pending_message_reports_count,
		online,
		wca_connected,
		zkt_connected,
	] = await Promise.all([
		// Six distinct-member counts in one pass over the last two months of heartbeats.
		// The end minute is inclusive, so a member active this very minute counts today,
		// as in the daily series below; the previous windows shift by the same amount.
		prisma.$queryRaw<Array<Record<string, bigint>>>`
			SELECT
				COUNT(DISTINCT user_id) FILTER (WHERE minute_bucket >= ${bucket(w.day.current.start)} AND minute_bucket <= ${bucket(w.day.current.end)}) AS dau,
				COUNT(DISTINCT user_id) FILTER (WHERE minute_bucket >= ${bucket(w.day.previous.start)} AND minute_bucket <= ${bucket(w.day.previous.end)}) AS dau_prev,
				COUNT(DISTINCT user_id) FILTER (WHERE minute_bucket >= ${bucket(w.week.current.start)} AND minute_bucket <= ${bucket(w.week.current.end)}) AS wau,
				COUNT(DISTINCT user_id) FILTER (WHERE minute_bucket >= ${bucket(w.week.previous.start)} AND minute_bucket <= ${bucket(w.week.previous.end)}) AS wau_prev,
				COUNT(DISTINCT user_id) FILTER (WHERE minute_bucket >= ${bucket(w.month.current.start)} AND minute_bucket <= ${bucket(w.month.current.end)}) AS mau,
				COUNT(DISTINCT user_id) FILTER (WHERE minute_bucket >= ${bucket(w.month.previous.start)} AND minute_bucket <= ${bucket(w.month.previous.end)}) AS mau_prev
			FROM user_activity_heartbeat
			WHERE minute_bucket >= ${bucket(new Date(Math.min(w.month.previous.start.getTime(), w.week.previous.start.getTime())))}
		`,
		prisma.$queryRaw<Array<{day: string; count: bigint}>>`
			SELECT to_char(to_timestamp(minute_bucket * 60) AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS day,
				COUNT(DISTINCT user_id) AS count
			FROM user_activity_heartbeat
			WHERE minute_bucket >= ${bucket(series.start)}
			GROUP BY day
		`,
		prisma.userAccount.count(),
		prisma.userAccount.count({where: {created_at: range(w.day.current)}}),
		prisma.userAccount.count({where: {created_at: range(w.day.previous)}}),
		prisma.userAccount.count({where: {created_at: range(w.week.current)}}),
		prisma.userAccount.count({where: {created_at: range(w.week.previous)}}),
		prisma.solve.count({where: {created_at: range(w.day.current), ...TIMER_SOLVE}}),
		prisma.solve.count({where: {created_at: range(w.day.previous), ...TIMER_SOLVE}}),
		prisma.solve.count({where: {created_at: range(w.week.current), ...TIMER_SOLVE}}),
		prisma.solve.count({where: {created_at: range(w.week.previous), ...TIMER_SOLVE}}),
		prisma.solve.count({where: TIMER_SOLVE}),
		prisma.userAccount.count({where: {OR: [{is_pro: true}, {is_premium: true}]}}),
		// The rules below follow classifyMembership (server/util/pro_membership.ts): Premium
		// decides the tier, and a store product only counts under Pro, since granting
		// Premium clears is_pro but leaves the old product id behind.
		prisma.userAccount.count({where: {is_pro: true, is_premium: false, iap_product_id: {not: null}}}),
		prisma.userAccount.count({
			where: {
				OR: [
					{is_premium: true, premium_expires_at: {gt: now, lte: expiringUntil}},
					{is_premium: false, is_pro: true, pro_expires_at: {gt: now, lte: expiringUntil}},
				],
			},
		}),
		prisma.userAccount.count({
			where: {is_pro: true, is_premium: false, iap_product_id: {not: null}, iap_billing_issue_at: {not: null}},
		}),
		prisma.report.count({where: {resolved_at: null}}),
		prisma.supportTicket.count({where: {resolved_at: null}}),
		prisma.messageReport.count({where: {status: 'OPEN'}}),
		getOnlineCounts(),
		prisma.integration.count({where: {service_name: 'wca'}}),
		prisma.integration.count({where: {service_name: 'zkt'}}),
	]);

	const a = active[0] ?? {};
	const n = (key: string) => Number(a[key] ?? 0);

	return {
		total_users,
		dau: n('dau'),
		wau: n('wau'),
		mau: n('mau'),
		dau_prev: n('dau_prev'),
		wau_prev: n('wau_prev'),
		mau_prev: n('mau_prev'),
		dau_series: fillDailySeries(
			series.keys,
			dailyRows.map((r) => ({day: r.day, count: Number(r.count)}))
		),
		signups_today,
		signups_week,
		signups_today_prev,
		signups_week_prev,
		solves_today,
		solves_week,
		solves_today_prev,
		solves_week_prev,
		solves_total,
		pro_users_count,
		pro_paid_count,
		pro_expiring_count,
		pro_billing_issue_count,
		pending_reports_count,
		pending_support_tickets_count,
		pending_message_reports_count,
		online_users: online.uniqueUsers,
		online_anonymous: online.anonymous,
		wca_connected,
		zkt_connected,
		// Injected by docker-compose from the deploy workflow. Rides along on this query
		// so the dashboard still makes a single request.
		app_version: process.env.APP_VERSION || 'dev',
		build_sha: process.env.RELEASE_NAME || 'dev',
	};
}
