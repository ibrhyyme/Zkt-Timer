import React from 'react';
import SelectMenu from '../../common/select_menu/SelectMenu';
import {gql} from '@apollo/client';
import {useTranslation} from 'react-i18next';
import {Link, useHistory} from 'react-router-dom';
import {
	ArrowClockwise,
	CaretDown,
	CaretUp,
	ChatCircleText,
	ChatsCircle,
	CheckCircle,
	CrownSimple,
	Cube,
	Flag,
	Hourglass,
	Lifebuoy,
	Storefront,
	UserPlus,
	Users,
	UsersThree,
	WarningCircle,
	WifiHigh,
	Eye,
} from 'phosphor-react';
import {gqlQuery} from '../../api';
import AvatarImage from '../../common/avatar/avatar_image/AvatarImage';
import {socketClient} from '../../../util/socket/socketio';
import GrowthReportPanel from './GrowthReportPanel';
import DauSparkline, {DailyCount} from './DauSparkline';
import IconButton from '../../common/icon_button/IconButton';
import Button from '../../common/button/Button';
import {openDirectMessage} from '../../../util/chat-bubbles';
import {computeDelta} from './dashboard_delta';
import {openManageUser} from '../manage_user/manage_user_util';
import './AdminDashboard.scss';

// Loaded once on open, again from the Refresh button, and when the tab comes back into
// view after this long. Nothing runs while the page sits idle (owner's battery rule).
const REFRESH_ON_RETURN_MS = 60_000;

type ActivityPanel = 'day' | 'week' | 'month' | 'online';
// The signup and solve cards open the growth report in place. A total starts on the
// all-years table; a "today"/"this week" card starts on this month's days. "Total users"
// keeps its link to /admin/users: the report is one card away.
type ReportPanel = 'signups_today' | 'signups_week' | 'solves_today' | 'solves_week' | 'solves_total';
type ExpandedPanel = ActivityPanel | ReportPanel;

const REPORT_PRESET: Record<ReportPanel, {metric: 'signups' | 'solves'; thisMonth: boolean}> = {
	signups_today: {metric: 'signups', thisMonth: true},
	signups_week: {metric: 'signups', thisMonth: true},
	solves_today: {metric: 'solves', thisMonth: true},
	solves_week: {metric: 'solves', thisMonth: true},
	solves_total: {metric: 'solves', thisMonth: false},
};

interface DashboardStats {
	total_users: number;
	dau: number;
	wau: number;
	mau: number;
	dau_prev: number;
	wau_prev: number;
	mau_prev: number;
	dau_series: DailyCount[];
	yau: number;
	anon_dau: number;
	anon_wau: number;
	anon_mau: number;
	anon_yau: number;
	anon_dau_prev: number | null;
	anon_wau_prev: number | null;
	anon_mau_prev: number | null;
	anon_series: DailyCount[];
	anon_since: string | null;
	signups_today: number;
	signups_week: number;
	signups_today_prev: number;
	signups_week_prev: number;
	solves_today: number;
	solves_week: number;
	solves_today_prev: number;
	solves_week_prev: number;
	solves_total: number;
	pro_users_count: number;
	pro_paid_count: number;
	pro_expiring_count: number;
	pro_billing_issue_count: number;
	pending_reports_count: number;
	pending_support_tickets_count: number;
	pending_message_reports_count: number;
	online_anonymous: number;
	wca_connected: number;
	zkt_connected: number;
	app_version?: string | null;
	build_sha?: string | null;
}

const STATS_QUERY = gql`
	query AdminDashboardStats {
		adminDashboardStats {
			total_users
			dau
			wau
			mau
			dau_prev
			wau_prev
			mau_prev
			dau_series {
				day
				count
			}
			yau
			anon_dau
			anon_wau
			anon_mau
			anon_yau
			anon_dau_prev
			anon_wau_prev
			anon_mau_prev
			anon_series {
				day
				count
			}
			anon_since
			signups_today
			signups_week
			signups_today_prev
			signups_week_prev
			solves_today
			solves_week
			solves_today_prev
			solves_week_prev
			solves_total
			pro_users_count
			pro_paid_count
			pro_expiring_count
			pro_billing_issue_count
			pending_reports_count
			pending_support_tickets_count
			pending_message_reports_count
			online_anonymous
			wca_connected
			zkt_connected
			app_version
			build_sha
		}
	}
`;

const ACTIVE_USERS_QUERY = gql`
	query AdminActiveUsers($period: String!, $monthYear: String) {
		adminActiveUsers(period: $period, monthYear: $monthYear) {
			rows {
				user {
					id
					username
					is_pro
					profile {
						pfp_image {
							id
							user_id
							storage_path
						}
					}
				}
				active_minutes
				last_seen_at
			}
			total_active_users
			total_active_minutes
			available_months
		}
	}
`;

interface RowUser {
	id: string;
	username: string;
	is_pro: boolean;
	profile?: {
		pfp_image?: {id: string; user_id: string; storage_path: string} | null;
	};
}

interface OnlineUserRow {
	tabCount: number;
	user: RowUser;
}

interface ActiveUserRow {
	user: RowUser;
	active_minutes: number;
	last_seen_at?: string | null;
}

interface AdminActiveUsersResult {
	rows: ActiveUserRow[];
	total_active_users: number;
	total_active_minutes: number;
	available_months: string[];
}

function useNumberFormat() {
	const {i18n} = useTranslation();
	return React.useMemo(() => {
		try {
			return new Intl.NumberFormat(i18n.language);
		} catch {
			return new Intl.NumberFormat();
		}
	}, [i18n.language]);
}

interface Comparison {
	current: number;
	previous: number;
	/** The previous period in words, e.g. "Yesterday by now: 14". */
	text: string;
}

interface CardProps {
	icon: React.ReactNode;
	label: string;
	value: number | string;
	sub?: string;
	compare?: Comparison;
	/** Something here needs a look (a failed payment). */
	attention?: boolean;
	to?: string;
	onClick?: () => void;
	expanded?: boolean;
}

function StatCard({icon, label, value, sub, compare, attention, to, onClick, expanded}: CardProps) {
	const fmt = useNumberFormat();
	const delta = compare ? computeDelta(compare.current, compare.previous) : null;
	const expandable = !!onClick;

	const content = (
		<div
			className={[
				'zt-admin-dashboard__card',
				attention ? 'zt-admin-dashboard__card--attention' : '',
				expanded ? 'zt-admin-dashboard__card--expanded' : '',
			].join(' ')}
		>
			<div className="zt-admin-dashboard__card-label">
				<span className="zt-admin-dashboard__card-icon">{icon}</span>
				<span>{label}</span>
			</div>
			<div className="zt-admin-dashboard__card-value">{typeof value === 'number' ? fmt.format(value) : value}</div>
			{delta && compare && (
				<div className="zt-admin-dashboard__card-delta">
					<span className={`zt-admin-dashboard__delta zt-admin-dashboard__delta--${delta.direction}`}>
						{delta.direction === 'up' ? '↑' : delta.direction === 'down' ? '↓' : '→'} {delta.label}
					</span>
					<span className="zt-admin-dashboard__card-sub">{compare.text}</span>
				</div>
			)}
			{sub && <div className="zt-admin-dashboard__card-sub">{sub}</div>}
			{expandable && (
				<span className="zt-admin-dashboard__card-caret" aria-hidden="true">
					{expanded ? <CaretUp size={16} weight="bold" /> : <CaretDown size={16} weight="bold" />}
				</span>
			)}
		</div>
	);

	if (to) {
		return (
			<Link to={to} className="zt-admin-dashboard__card-link">
				{content}
			</Link>
		);
	}
	if (onClick) {
		return (
			<button type="button" onClick={onClick} aria-expanded={!!expanded} className="zt-admin-dashboard__card-button">
				{content}
			</button>
		);
	}
	return content;
}

function formatDuration(minutes: number, t: (k: string) => string): string {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	if (h === 0) return `${m} ${t('admin_dashboard.duration_min')}`;
	if (m === 0) return `${h} ${t('admin_dashboard.duration_hour')}`;
	return `${h} ${t('admin_dashboard.duration_hour')} ${m} ${t('admin_dashboard.duration_min')}`;
}

function formatRelative(iso: string | null | undefined, t: (k: string, opts?: any) => string): string {
	if (!iso) return '-';
	const ms = Date.now() - new Date(iso).getTime();
	const min = Math.floor(ms / 60000);
	if (min < 1) return t('admin_dashboard.just_now');
	if (min < 60) return t('admin_dashboard.min_ago', {count: min});
	const h = Math.floor(min / 60);
	if (h < 24) return t('admin_dashboard.hour_ago', {count: h});
	const d = Math.floor(h / 24);
	return t('admin_dashboard.day_ago', {count: d});
}

function formatMonthLabel(ym: string, locale: string): string {
	const m = /^(\d{4})-(\d{2})$/.exec(ym);
	if (!m) return ym;
	const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
	try {
		return new Intl.DateTimeFormat(locale, {month: 'long', year: 'numeric'}).format(date);
	} catch {
		return ym;
	}
}

function formatClock(d: Date, locale: string): string {
	try {
		return new Intl.DateTimeFormat(locale, {hour: '2-digit', minute: '2-digit'}).format(d);
	} catch {
		return d.toTimeString().slice(0, 5);
	}
}

function getCurrentIstanbulMonthYear(): string {
	const parts = new Intl.DateTimeFormat('en-GB', {
		timeZone: 'Europe/Istanbul',
		year: 'numeric',
		month: '2-digit',
	}).formatToParts(new Date());
	const year = parts.find((p) => p.type === 'year')?.value || '';
	const month = parts.find((p) => p.type === 'month')?.value || '';
	return `${year}-${month}`;
}

/** A row that opens the member's admin page, by mouse or keyboard. */
function rowLinkProps(open: () => void) {
	return {
		role: 'link' as const,
		tabIndex: 0,
		onClick: open,
		onKeyDown: (e: React.KeyboardEvent) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				open();
			}
		},
	};
}

function ActiveUsersPanel({period}: {period: 'day' | 'week' | 'month'}) {
	const {t, i18n} = useTranslation();
	const history = useHistory();
	const [result, setResult] = React.useState<AdminActiveUsersResult | null>(null);
	const [loading, setLoading] = React.useState(true);
	const [failed, setFailed] = React.useState(false);
	const [attempt, setAttempt] = React.useState(0);
	const [selectedMonth, setSelectedMonth] = React.useState<string | null>(null);

	const currentMonth = React.useMemo(() => getCurrentIstanbulMonthYear(), []);
	const effectiveMonth = period === 'month' ? selectedMonth ?? currentMonth : null;

	React.useEffect(() => {
		let cancelled = false;
		setLoading(true);
		setFailed(false);
		const variables: {period: string; monthYear?: string} = {period};
		if (period === 'month' && selectedMonth && selectedMonth !== currentMonth) {
			variables.monthYear = selectedMonth;
		}
		gqlQuery<{adminActiveUsers: AdminActiveUsersResult}>(ACTIVE_USERS_QUERY, variables, 'no-cache')
			.then((res) => {
				if (!cancelled) setResult(res.data.adminActiveUsers || null);
			})
			.catch(() => {
				// A failed request is not an empty week: say so, or the card's count and an
				// empty list contradict each other.
				if (!cancelled) {
					setResult(null);
					setFailed(true);
				}
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [period, selectedMonth, currentMonth, attempt]);

	const monthOptions = React.useMemo(() => {
		if (period !== 'month') return [];
		const fromServer = result?.available_months ?? [];
		const merged = Array.from(new Set([currentMonth, ...fromServer]));
		merged.sort((a, b) => (a < b ? 1 : -1));
		return merged;
	}, [period, result?.available_months, currentMonth]);

	return (
		<div className="zt-admin-dashboard__expand-panel">
			{period === 'month' && monthOptions.length > 0 && (
				<div className="zt-admin-dashboard__month-controls">
					<span className="zt-admin-dashboard__month-label">{t('admin_dashboard.select_month')}</span>
					<SelectMenu
						value={effectiveMonth ?? currentMonth}
						onChange={(value) => setSelectedMonth(value === currentMonth ? null : value)}
						ariaLabel={t('admin_dashboard.select_month')}
						options={monthOptions.map((ym) => ({
							value: ym,
							label: ym === currentMonth ? t('admin_dashboard.this_month') : formatMonthLabel(ym, i18n.language),
						}))}
					/>
				</div>
			)}

			{!loading && result && result.rows.length > 0 && (
				<div className="zt-admin-dashboard__panel-summary">
					{t('admin_dashboard.month_summary', {
						users: result.total_active_users,
						duration: formatDuration(result.total_active_minutes, t),
					})}
					{/* The totals count the whole window; the table stops at the server's
					    row limit. Say so rather than letting the two numbers disagree. */}
					{result.rows.length < result.total_active_users && (
						<span className="zt-admin-dashboard__panel-summary-note">
							{t('admin_dashboard.rows_truncated', {count: result.rows.length})}
						</span>
					)}
				</div>
			)}

			{loading && <div className="zt-admin-dashboard__table-loading">{t('admin_dashboard.loading')}</div>}

			{!loading && failed && (
				<div className="zt-admin-dashboard__table-empty">
					<p>{t('admin_dashboard.load_failed')}</p>
					<Button
						text={t('admin_dashboard.refresh')}
						icon={<ArrowClockwise weight="bold" />}
						small
						onClick={() => setAttempt((n) => n + 1)}
					/>
				</div>
			)}

			{!loading && !failed && (!result || result.rows.length === 0) && (
				<div className="zt-admin-dashboard__table-empty">{t('admin_dashboard.no_active_users')}</div>
			)}

			{!loading && result && result.rows.length > 0 && (
				<div className="zt-admin-dashboard__table">
					<div className="zt-admin-dashboard__table-header">
						<span>{t('admin_dashboard.tbl_user')}</span>
						<span>{t('admin_dashboard.tbl_active_time')}</span>
						<span>{t('admin_dashboard.tbl_last_seen')}</span>
					</div>
					{result.rows.map((row) => (
						<div
							key={row.user.id}
							className="zt-admin-dashboard__table-row zt-admin-dashboard__table-row--clickable"
							{...rowLinkProps(() => openManageUser(history, row.user.id))}
						>
							<span className="zt-admin-dashboard__table-user">
								<AvatarImage user={row.user as any} tiny />
								<span className="zt-admin-dashboard__table-username">{row.user.username}</span>
							</span>
							<span className="zt-admin-dashboard__table-time">{formatDuration(row.active_minutes, t)}</span>
							<span className="zt-admin-dashboard__table-last">{formatRelative(row.last_seen_at, t)}</span>
						</div>
					))}
				</div>
			)}
		</div>
	);
}

function sortOnlineUsers(users: OnlineUserRow[] | null | undefined): OnlineUserRow[] {
	if (!users || users.length === 0) return [];
	return [...users].sort((a, b) => b.tabCount - a.tabCount);
}

/**
 * The live list of signed-in members online. The card's number is this list's length,
 * so the card and the list it opens can never disagree. The server pushes a new list
 * only when a member connects or leaves; nothing is polled.
 */
function useOnlineUsers(): OnlineUserRow[] | null {
	const [rows, setRows] = React.useState<OnlineUserRow[] | null>(null);

	React.useEffect(() => {
		const socket = socketClient();
		let cancelled = false;

		function apply(users: OnlineUserRow[]) {
			if (!cancelled) setRows(sortOnlineUsers(users));
		}

		function startWatch() {
			socket.emit('admin:watch_online', apply);
		}

		startWatch();
		socket.on('admin:online_users_changed', apply);
		// The server has no rejoin for this room, so a reconnect asks again.
		socket.on('connect', startWatch);

		return () => {
			cancelled = true;
			socket.off('admin:online_users_changed', apply);
			socket.off('connect', startWatch);
			if (socket.connected) {
				socket.emit('admin:unwatch_online');
			}
		};
	}, []);

	return rows;
}

function OnlineUsersPanel({rows}: {rows: OnlineUserRow[] | null}) {
	const history = useHistory();
	const {t} = useTranslation();

	return (
		<div className="zt-admin-dashboard__expand-panel">
			{rows === null && <div className="zt-admin-dashboard__table-loading">{t('admin_dashboard.loading')}</div>}

			{rows !== null && rows.length === 0 && (
				<div className="zt-admin-dashboard__table-empty">{t('admin_dashboard.online_empty')}</div>
			)}

			{rows !== null && rows.length > 0 && (
				<div className="zt-admin-dashboard__table zt-admin-dashboard__table--online">
					<div className="zt-admin-dashboard__table-header">
						<span>{t('admin_dashboard.tbl_user')}</span>
						<span>{t('admin_dashboard.tbl_tabs')}</span>
						<span />
					</div>
					{rows.map((row) => (
						<div
							key={row.user.id}
							className="zt-admin-dashboard__table-row zt-admin-dashboard__table-row--clickable"
							{...rowLinkProps(() => openManageUser(history, row.user.id))}
						>
							<span className="zt-admin-dashboard__table-user">
								<AvatarImage user={row.user as any} tiny />
								<span className="zt-admin-dashboard__table-username">{row.user.username}</span>
							</span>
							<span className="zt-admin-dashboard__table-time">{row.tabCount}</span>
							<IconButton
								icon={<ChatCircleText weight="bold" />}
								label={t('admin_dashboard.send_message')}
								size="sm"
								variant="ghost"
								onClick={(e) => {
									e.stopPropagation();
									openDirectMessage(history, row.user);
								}}
							/>
						</div>
					))}
				</div>
			)}
		</div>
	);
}

interface PendingItem {
	key: string;
	count: number;
	label: string;
	to: string;
	icon: React.ReactNode;
}

/** Open moderation work. Only what is waiting shows; nothing waiting is one quiet line. */
function PendingStrip({stats}: {stats: DashboardStats}) {
	const {t} = useTranslation();
	const fmt = useNumberFormat();

	const items: PendingItem[] = [
		{
			key: 'reports',
			count: stats.pending_reports_count,
			label: t('admin_dashboard.pending_reports'),
			to: '/admin/reports',
			icon: <Flag size={18} weight="bold" />,
		},
		{
			key: 'support',
			count: stats.pending_support_tickets_count,
			label: t('admin_dashboard.pending_support_tickets'),
			to: '/admin/reports?tab=support',
			icon: <Lifebuoy size={18} weight="bold" />,
		},
		{
			key: 'messages',
			count: stats.pending_message_reports_count,
			label: t('admin_dashboard.pending_message_reports'),
			to: '/admin/reports?tab=messages',
			icon: <ChatsCircle size={18} weight="bold" />,
		},
	].filter((item) => item.count > 0);

	if (items.length === 0) {
		return (
			<div className="zt-admin-dashboard__pending-none">
				<CheckCircle size={18} weight="bold" />
				<span>{t('admin_dashboard.pending_none')}</span>
			</div>
		);
	}

	return (
		<nav className="zt-admin-dashboard__pending" aria-label={t('admin_dashboard.pending_title')}>
			{items.map((item) => (
				<Link key={item.key} to={item.to} className="zt-admin-dashboard__pending-item">
					<span className="zt-admin-dashboard__pending-icon">{item.icon}</span>
					<span className="zt-admin-dashboard__pending-label">{item.label}</span>
					<span className="zt-admin-dashboard__pending-count">{fmt.format(item.count)}</span>
				</Link>
			))}
		</nav>
	);
}

export default function AdminDashboard() {
	const {t, i18n} = useTranslation();
	const fmt = useNumberFormat();
	const [stats, setStats] = React.useState<DashboardStats | null>(null);
	const [loading, setLoading] = React.useState(false);
	const [failed, setFailed] = React.useState(false);
	const [loadedAt, setLoadedAt] = React.useState<Date | null>(null);
	const [expanded, setExpanded] = React.useState<ExpandedPanel | null>(null);
	const onlineRows = useOnlineUsers();

	const lastLoadRef = React.useRef(0);
	const inFlightRef = React.useRef(false);

	const load = React.useCallback(async () => {
		if (inFlightRef.current) return;
		inFlightRef.current = true;
		setLoading(true);
		try {
			const res = await gqlQuery<{adminDashboardStats: DashboardStats}>(STATS_QUERY, {}, 'no-cache');
			setStats(res.data.adminDashboardStats);
			setFailed(false);
			const now = new Date();
			lastLoadRef.current = now.getTime();
			setLoadedAt(now);
		} catch (err) {
			console.error('dashboard stats fetch failed:', err);
			setFailed(true);
		} finally {
			inFlightRef.current = false;
			setLoading(false);
		}
	}, []);

	React.useEffect(() => {
		load();
		function onVisible() {
			if (document.visibilityState === 'visible' && Date.now() - lastLoadRef.current >= REFRESH_ON_RETURN_MS) load();
		}
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	}, [load]);

	function toggle(panel: ExpandedPanel) {
		return {onClick: () => setExpanded((prev) => (prev === panel ? null : panel)), expanded: expanded === panel};
	}

	function renderReport(metric: 'signups' | 'solves') {
		if (!expanded || !(expanded in REPORT_PRESET)) return null;
		const preset = REPORT_PRESET[expanded as ReportPanel];
		if (preset.metric !== metric) return null;
		const [y, m] = getCurrentIstanbulMonthYear().split('-').map(Number);
		return (
			<GrowthReportPanel
				key={expanded}
				metric={metric}
				initialYear={preset.thisMonth ? y : null}
				initialMonth={preset.thisMonth ? m : null}
			/>
		);
	}

	if (!stats) {
		return (
			<div className="zt-admin-dashboard">
				<div className="zt-admin-dashboard__loading">
					{failed ? (
						<>
							<p>{t('admin_dashboard.load_failed')}</p>
							<Button text={t('admin_dashboard.refresh')} icon={<ArrowClockwise weight="bold" />} small onClick={load} />
						</>
					) : (
						t('admin_dashboard.loading')
					)}
				</div>
			</div>
		);
	}

	const vsDay = (current: number, previous: number): Comparison => ({
		current,
		previous,
		text: t('admin_dashboard.vs_day', {n: fmt.format(previous)}),
	});
	const vsWeek = (current: number, previous: number): Comparison => ({
		current,
		previous,
		text: t('admin_dashboard.vs_week', {n: fmt.format(previous)}),
	});
	const vsMonth = (current: number, previous: number): Comparison => ({
		current,
		previous,
		text: t('admin_dashboard.vs_month', {n: fmt.format(previous)}),
	});
	// Activity cards show members plus anonymous devices. Until anonymous counting covers
	// the previous window the server sends no previous anonymous count, and the card
	// shows no comparison rather than members-only against members plus devices.
	const activity = (members: number, anon: number, membersPrev: number | null, anonPrev: number | null, vs = vsDay) => ({
		value: members + anon,
		sub: t('admin_dashboard.visitors_split', {members: fmt.format(members), anon: fmt.format(anon)}),
		compare: membersPrev === null || anonPrev === null ? undefined : vs(members + anon, membersPrev + anonPrev),
	});
	const anonSince = stats.anon_since ? new Date(stats.anon_since) : null;
	// The note stays until counting has run for a whole year, when the year card is complete.
	const anonPartial = !anonSince || Date.now() - anonSince.getTime() < 366 * 24 * 60 * 60 * 1000;

	return (
		<div className="zt-admin-dashboard">
			<div className="zt-admin-dashboard__container">
				<div className="zt-admin-dashboard__header">
					<h1 className="zt-admin-dashboard__title">{t('admin_dashboard.title')}</h1>
					<div className="zt-admin-dashboard__refresh">
						<span className="zt-admin-dashboard__refresh-time">
							{failed
								? t('admin_dashboard.load_failed')
								: loadedAt && t('admin_dashboard.updated_at', {time: formatClock(loadedAt, i18n.language)})}
						</span>
						<Button
							text={t('admin_dashboard.refresh')}
							icon={<ArrowClockwise weight="bold" />}
							small
							disabled={loading}
							onClick={load}
						/>
					</div>
				</div>

				<PendingStrip stats={stats} />

				<section className="zt-admin-dashboard__section">
					<h2 className="zt-admin-dashboard__section-title">{t('admin_dashboard.now')}</h2>
					<div className="zt-admin-dashboard__grid zt-admin-dashboard__grid--pair">
						<StatCard
							icon={<WifiHigh size={16} weight="bold" />}
							label={t('admin_dashboard.online_members')}
							value={onlineRows === null ? '-' : onlineRows.length}
							sub={t('admin_dashboard.online_live')}
							{...toggle('online')}
						/>
						<StatCard
							icon={<Eye size={16} weight="bold" />}
							label={t('admin_dashboard.online_anonymous')}
							value={stats.online_anonymous}
							sub={loadedAt ? t('admin_dashboard.as_of', {time: formatClock(loadedAt, i18n.language)}) : undefined}
						/>
					</div>
					{expanded === 'online' && <OnlineUsersPanel rows={onlineRows} />}
				</section>

				<section className="zt-admin-dashboard__section">
					<h2 className="zt-admin-dashboard__section-title">{t('admin_dashboard.activity')}</h2>
					<div className="zt-admin-dashboard__activity">
						<div className="zt-admin-dashboard__grid zt-admin-dashboard__grid--activity">
							<StatCard
								icon={<UsersThree size={16} weight="bold" />}
								label={t('admin_dashboard.dau')}
								{...activity(stats.dau, stats.anon_dau, stats.dau_prev, stats.anon_dau_prev, vsDay)}
								{...toggle('day')}
							/>
							<StatCard
								icon={<UsersThree size={16} weight="bold" />}
								label={t('admin_dashboard.wau')}
								{...activity(stats.wau, stats.anon_wau, stats.wau_prev, stats.anon_wau_prev, vsWeek)}
								{...toggle('week')}
							/>
							<StatCard
								icon={<UsersThree size={16} weight="bold" />}
								label={t('admin_dashboard.mau')}
								{...activity(stats.mau, stats.anon_mau, stats.mau_prev, stats.anon_mau_prev, vsMonth)}
								{...toggle('month')}
							/>
							<StatCard
								icon={<UsersThree size={16} weight="bold" />}
								label={t('admin_dashboard.yau')}
								{...activity(stats.yau, stats.anon_yau, null, null)}
							/>
						</div>
						<DauSparkline series={stats.dau_series} anonSeries={stats.anon_series} />
					</div>
					{anonPartial && (
						<p className="zt-admin-dashboard__activity-note">
							{anonSince
								? t('admin_dashboard.anon_since_note', {
										date: new Intl.DateTimeFormat(i18n.language, {dateStyle: 'long'}).format(anonSince),
								  })
								: t('admin_dashboard.anon_not_started')}
						</p>
					)}
					{(expanded === 'day' || expanded === 'week' || expanded === 'month') && <ActiveUsersPanel period={expanded} />}
				</section>

				<section className="zt-admin-dashboard__section">
					<h2 className="zt-admin-dashboard__section-title">{t('admin_dashboard.growth')}</h2>
					<div className="zt-admin-dashboard__grid zt-admin-dashboard__grid--growth">
						<StatCard
							icon={<Users size={16} weight="bold" />}
							label={t('admin_dashboard.total_users')}
							value={stats.total_users}
							sub={t('admin_dashboard.linked_accounts', {
								wca: fmt.format(stats.wca_connected),
								zkt: fmt.format(stats.zkt_connected),
							})}
							to="/admin/users"
						/>
						<StatCard
							icon={<UserPlus size={16} weight="bold" />}
							label={t('admin_dashboard.signups_today')}
							value={stats.signups_today}
							compare={vsDay(stats.signups_today, stats.signups_today_prev)}
							{...toggle('signups_today')}
						/>
						<StatCard
							icon={<UserPlus size={16} weight="bold" />}
							label={t('admin_dashboard.signups_week')}
							value={stats.signups_week}
							compare={vsWeek(stats.signups_week, stats.signups_week_prev)}
							{...toggle('signups_week')}
						/>
						<StatCard
							icon={<Cube size={16} weight="bold" />}
							label={t('admin_dashboard.solves_today')}
							value={stats.solves_today}
							compare={vsDay(stats.solves_today, stats.solves_today_prev)}
							{...toggle('solves_today')}
						/>
						<StatCard
							icon={<Cube size={16} weight="bold" />}
							label={t('admin_dashboard.solves_week')}
							value={stats.solves_week}
							compare={vsWeek(stats.solves_week, stats.solves_week_prev)}
							{...toggle('solves_week')}
						/>
						<StatCard
							icon={<Cube size={16} weight="bold" />}
							label={t('admin_dashboard.solves_total')}
							value={stats.solves_total}
							sub={t('admin_dashboard.solves_total_sub')}
							{...toggle('solves_total')}
						/>
					</div>
					{renderReport('signups')}
					{renderReport('solves')}
				</section>

				<section className="zt-admin-dashboard__section">
					<h2 className="zt-admin-dashboard__section-title">{t('admin_dashboard.revenue')}</h2>
					<div className="zt-admin-dashboard__grid zt-admin-dashboard__grid--four">
						<StatCard
							icon={<CrownSimple size={16} weight="bold" />}
							label={t('admin_dashboard.pro_members')}
							value={stats.pro_users_count}
							to="/admin/pro-users"
						/>
						<StatCard
							icon={<Storefront size={16} weight="bold" />}
							label={t('admin_dashboard.pro_store')}
							value={stats.pro_paid_count}
							to="/admin/pro-users"
						/>
						<StatCard
							icon={<Hourglass size={16} weight="bold" />}
							label={t('admin_dashboard.pro_expiring')}
							value={stats.pro_expiring_count}
							to="/admin/pro-users"
						/>
						<StatCard
							icon={<WarningCircle size={16} weight="bold" />}
							label={t('admin_dashboard.pro_billing_issue')}
							value={stats.pro_billing_issue_count}
							attention={stats.pro_billing_issue_count > 0}
							to="/admin/pro-users"
						/>
					</div>
				</section>

				{/* The number to put in a release announcement; the build SHA beside it
				    answers "is this really live?" without a second lookup. */}
				<footer className="zt-admin-dashboard__version">
					<span>{t('admin_dashboard.version')}</span>
					<span className="zt-admin-dashboard__version-value">{stats.app_version || 'dev'}</span>
					<span>·</span>
					<span className="zt-admin-dashboard__version-value">{stats.build_sha || 'dev'}</span>
				</footer>
			</div>
		</div>
	);
}
