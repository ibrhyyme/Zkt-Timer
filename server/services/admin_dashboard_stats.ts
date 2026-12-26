import {getPrisma} from '../database';
import {AdminDashboardStats} from '../schemas/SiteConfig.schema';
import {getOnlineCounts} from './socket_util';
import {dateToMinuteBucket} from '../util/calendar_window';
import {countStoreMembers, summarizeRevenue} from '../util/store_revenue';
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
	const anonFrom = new Date(Math.min(w.year.start.getTime(), w.month.previous.start.getTime(), w.week.previous.start.getTime()));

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
		storeMembers,
		storePayments,
		pro_expiring_count,
		pro_billing_issue_count,
		pending_reports_count,
		pending_support_tickets_count,
		pending_message_reports_count,
		online,
		wca_connected,
		zkt_connected,
		anonRows,
		anonDailyRows,
		anonSinceRows,
		yau,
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
		prisma.userAccount.findMany({
			where: {is_pro: true, is_premium: false, iap_product_id: {not: null}},
			select: {id: true, iap_product_id: true, iap_cancellation_at: true},
		}),
		prisma.storePayment.findMany(),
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
		// Anonymous devices per window, one pass: a device counts when it has a row in the
		// window and none of its rows there carries an account (bool_and over no rows is
		// null, so a device not seen in a window is not counted in it).
		prisma.$queryRaw<Array<Record<string, bigint>>>`
			SELECT
				COUNT(*) FILTER (WHERE d) AS anon_dau, COUNT(*) FILTER (WHERE dp) AS anon_dau_prev,
				COUNT(*) FILTER (WHERE wk) AS anon_wau, COUNT(*) FILTER (WHERE wkp) AS anon_wau_prev,
				COUNT(*) FILTER (WHERE m) AS anon_mau, COUNT(*) FILTER (WHERE mp) AS anon_mau_prev,
				COUNT(*) FILTER (WHERE y) AS anon_yau
			FROM (
				SELECT
					bool_and(user_id IS NULL) FILTER (WHERE first_at >= ${w.day.current.start} AND first_at <= ${w.day.current.end}) AS d,
					bool_and(user_id IS NULL) FILTER (WHERE first_at >= ${w.day.previous.start} AND first_at <= ${w.day.previous.end}) AS dp,
					bool_and(user_id IS NULL) FILTER (WHERE first_at >= ${w.week.current.start} AND first_at <= ${w.week.current.end}) AS wk,
					bool_and(user_id IS NULL) FILTER (WHERE first_at >= ${w.week.previous.start} AND first_at <= ${w.week.previous.end}) AS wkp,
					bool_and(user_id IS NULL) FILTER (WHERE first_at >= ${w.month.current.start} AND first_at <= ${w.month.current.end}) AS m,
					bool_and(user_id IS NULL) FILTER (WHERE first_at >= ${w.month.previous.start} AND first_at <= ${w.month.previous.end}) AS mp,
					bool_and(user_id IS NULL) FILTER (WHERE first_at >= ${w.year.start} AND first_at <= ${w.year.end}) AS y
				FROM daily_visitor
				WHERE first_at >= ${anonFrom}
				GROUP BY visitor_id
			) v
		`,
		prisma.$queryRaw<Array<{day: string; count: bigint}>>`
			SELECT to_char(day, 'YYYY-MM-DD') AS day, COUNT(*) AS count
			FROM daily_visitor
			WHERE day >= ${series.keys[0]}::date AND user_id IS NULL
			GROUP BY day
		`,
		prisma.$queryRaw<Array<{since: Date | null}>>`SELECT MIN(first_at) AS since FROM daily_visitor`,
		// last_seen_at, not heartbeats: those are kept for 90 days.
		prisma.userAccount.count({where: {last_seen_at: {gte: w.year.start}}}),
	]);

	const a = active[0] ?? {};
	const n = (key: string) => Number(a[key] ?? 0);
	const anon = anonRows[0] ?? {};
	const an = (key: string) => Number(anon[key] ?? 0);
	// Anonymous counting began with this table. Until it covers a previous window, a
	// comparison would set a whole period of members against members plus devices.
	const anonSince = anonSinceRows[0]?.since ?? null;
	const anonPrev = (key: string, previous: TimeWindow) =>
		anonSince && anonSince.getTime() <= previous.start.getTime() ? an(key) : null;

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
		yau,
		anon_dau: an('anon_dau'),
		anon_wau: an('anon_wau'),
		anon_mau: an('anon_mau'),
		anon_yau: an('anon_yau'),
		anon_dau_prev: anonPrev('anon_dau_prev', w.day.previous),
		anon_wau_prev: anonPrev('anon_wau_prev', w.week.previous),
		anon_mau_prev: anonPrev('anon_mau_prev', w.month.previous),
		anon_series: fillDailySeries(
			series.keys,
			anonDailyRows.map((r) => ({day: r.day, count: Number(r.count)}))
		),
		anon_since: anonSince,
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
		pro_paid_count: storeMembers.length,
		store_revenue: summarizeRevenue(storePayments),
		store_members: countStoreMembers(storeMembers, storePayments),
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
