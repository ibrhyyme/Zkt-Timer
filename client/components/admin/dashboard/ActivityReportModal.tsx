import React from 'react';
import {gql} from '@apollo/client';
import {useDispatch} from 'react-redux';
import {useHistory} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {ArrowClockwise, CaretLeft, CaretRight} from 'phosphor-react';
import {gqlQuery} from '../../api';
import AvatarImage from '../../common/avatar/avatar_image/AvatarImage';
import Button from '../../common/button/Button';
import IconButton from '../../common/icon_button/IconButton';
import ChoiceGroup from '../../common/choice_group/ChoiceGroup';
import {closeModal} from '../../../actions/general';
import {openManageUser} from '../manage_user/manage_user_util';
import {REPORT_PERIODS, ReportPeriod, shiftPeriod} from '../../../../shared/util/report_period';
import {ActivityBucket, activityRows, busiestRow, canGoForward, drillTarget, isCurrentPeriod} from './activity_report';
import {formatMinutes, istanbulTodayKey, periodLabel, rowLabel} from './report_format';
import {rowLinkProps} from './row_link';
import TopSolversPanel from './TopSolversPanel';

const ACTIVITY_REPORT_QUERY = gql`
	query AdminActivityReport($period: String!, $date: String!) {
		adminActivityReport(period: $period, date: $date) {
			period
			from
			to
			members
			anon
			member_minutes
			solves
			signups
			buckets {
				key
				members
				anon
				member_minutes
				solves
				signups
			}
			top_members {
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
				active_days
				last_seen_at
			}
			anon_since
		}
	}
`;

interface MemberRow {
	user: {id: string; username: string; is_pro: boolean; profile?: any};
	active_minutes: number;
	active_days: number;
	last_seen_at?: string | null;
}

interface ActivityReportData {
	period: ReportPeriod;
	from: string;
	to: string;
	members: number;
	anon: number;
	member_minutes: number;
	solves: number;
	signups: number;
	buckets: ActivityBucket[];
	top_members: MemberRow[];
	anon_since?: string | null;
}

interface Props {
	initialPeriod: ReportPeriod;
}

/**
 * The activity cards' numbers for any day, week, month or year: people (members plus
 * anonymous devices), members' active time, solves, sign-ups, the period day by day
 * (month by month for a year) with its busiest row, who solved most and who was
 * active longest. Opens on the clicked card's period; arrows walk back in time.
 */
export default function ActivityReportModal({initialPeriod}: Props) {
	const {t, i18n} = useTranslation();
	const dispatch = useDispatch();
	const history = useHistory();
	const today = React.useMemo(() => istanbulTodayKey(), []);
	const [period, setPeriod] = React.useState<ReportPeriod>(initialPeriod);
	const [date, setDate] = React.useState(today);
	const [data, setData] = React.useState<ActivityReportData | null>(null);
	const [loading, setLoading] = React.useState(true);
	const [failed, setFailed] = React.useState(false);
	const [attempt, setAttempt] = React.useState(0);
	const num = React.useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language]);

	React.useEffect(() => {
		let cancelled = false;
		setLoading(true);
		setFailed(false);
		gqlQuery<{adminActivityReport: ActivityReportData}>(ACTIVITY_REPORT_QUERY, {period, date}, 'no-cache')
			.then((res) => {
				if (!cancelled) setData(res.data.adminActivityReport);
			})
			.catch(() => {
				if (!cancelled) setFailed(true);
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [period, date, attempt]);

	function go(next: {period: ReportPeriod; date: string}) {
		setPeriod(next.period);
		setDate(next.date);
	}

	function openUser(id: string) {
		dispatch(closeModal());
		openManageUser(history, id);
	}

	const current = isCurrentPeriod(period, date, today);
	// Only an answer for the period on screen is shown; the previous one stays out of view
	// while the next loads, so a number never sits under the wrong label.
	const shown = data && data.period === period && data.from <= date && date <= data.to ? data : null;

	return (
		<div className="zt-admin-dashboard__modal">
			<div className="zt-admin-dashboard__modal-nav">
				<ChoiceGroup
					label={t('admin_dashboard.report_period')}
					value={period}
					onChange={(p) => go({period: p, date: current ? today : date})}
					options={REPORT_PERIODS.map((p) => ({value: p, label: t(`admin_dashboard.period_${p}`)}))}
				/>
				<div className="zt-admin-dashboard__modal-stepper">
					<IconButton
						icon={<CaretLeft weight="bold" />}
						label={t('admin_dashboard.period_previous')}
						size="sm"
						variant="ghost"
						onClick={() => setDate(shiftPeriod(period, date, -1))}
					/>
					<span className="zt-admin-dashboard__modal-period">{periodLabel(period, date, i18n.language)}</span>
					<IconButton
						icon={<CaretRight weight="bold" />}
						label={t('admin_dashboard.period_next')}
						size="sm"
						variant="ghost"
						disabled={!canGoForward(period, date, today)}
						onClick={() => setDate(shiftPeriod(period, date, 1))}
					/>
					{!current && <Button text={t('admin_dashboard.period_current')} small onClick={() => setDate(today)} />}
				</div>
			</div>

			<div className="zt-admin-dashboard__modal-body">
				{failed ? (
					<div className="zt-admin-dashboard__table-empty">
						<p>{t('admin_dashboard.load_failed')}</p>
						<Button text={t('admin_dashboard.refresh')} icon={<ArrowClockwise weight="bold" />} small onClick={() => setAttempt((n) => n + 1)} />
					</div>
				) : !shown || loading ? (
					<div className="zt-admin-dashboard__table-loading">{t('admin_dashboard.loading')}</div>
				) : (
					<ReportBody data={shown} today={today} current={current} num={num} onDrill={go} onUser={openUser} />
				)}

				<TopSolversPanel scope={{period, date}} />
			</div>
		</div>
	);
}

interface BodyProps {
	data: ActivityReportData;
	today: string;
	current: boolean;
	num: Intl.NumberFormat;
	onDrill: (target: {period: ReportPeriod; date: string}) => void;
	onUser: (id: string) => void;
}

function ReportBody({data, today, current, num, onDrill, onUser}: BodyProps) {
	const {t, i18n} = useTranslation();
	const rows = activityRows(data.period, data.from, data.to, data.buckets, today);
	const busiest = busiestRow(rows, 'total');
	const busiestSolves = busiestRow(rows, 'solves');
	const maxTotal = rows.reduce((m, r) => Math.max(m, r.total), 0);
	const unit = data.period === 'year' ? 'month' : 'day';
	// Anonymous counting began on anon_since: earlier days hold members only.
	const anonPartial = !data.anon_since || data.anon_since > data.from;

	const tiles = [
		{
			label: t('admin_dashboard.report_people'),
			value: num.format(data.members + data.anon),
			sub: t('admin_dashboard.visitors_split', {members: num.format(data.members), anon: num.format(data.anon)}),
		},
		{label: t('admin_dashboard.report_active_time'), value: formatMinutes(data.member_minutes, t), sub: t('admin_dashboard.report_members_only')},
		{label: t('admin_dashboard.report_col_solves'), value: num.format(data.solves)},
		{label: t('admin_dashboard.report_col_signups'), value: num.format(data.signups)},
	];

	const notes: string[] = [];
	if (busiest) {
		notes.push(
			t(`admin_dashboard.report_busiest_${unit}`, {label: rowLabel(busiest.key, i18n.language), n: num.format(busiest.total)})
		);
	}
	if (busiestSolves) {
		notes.push(
			t(`admin_dashboard.report_most_solves_${unit}`, {label: rowLabel(busiestSolves.key, i18n.language), n: num.format(busiestSolves.solves)})
		);
	}

	return (
		<>
			<div className="zt-admin-dashboard__modal-tiles">
				{tiles.map((tile) => (
					<div key={tile.label} className="zt-admin-dashboard__modal-tile">
						<span className="zt-admin-dashboard__modal-tile-label">{tile.label}</span>
						<span className="zt-admin-dashboard__modal-tile-value">{tile.value}</span>
						{tile.sub && <span className="zt-admin-dashboard__modal-tile-sub">{tile.sub}</span>}
					</div>
				))}
			</div>

			{(notes.length > 0 || current || anonPartial) && (
				<div className="zt-admin-dashboard__report-notes">
					{notes.length > 0 && <p className="zt-admin-dashboard__report-lead">{notes.join(' · ')}</p>}
					{current && <p>{t('admin_dashboard.report_running')}</p>}
					{anonPartial && (
						<p>
							{data.anon_since
								? t('admin_dashboard.report_anon_since', {
										date: new Intl.DateTimeFormat(i18n.language, {dateStyle: 'long', timeZone: 'UTC'}).format(
											new Date(`${data.anon_since}T00:00:00Z`)
										),
								  })
								: t('admin_dashboard.anon_not_started')}
						</p>
					)}
				</div>
			)}

			{rows.length > 0 && (
				<section className="zt-admin-dashboard__report-block">
					<h4 className="zt-admin-dashboard__report-subtitle">
						{t(unit === 'month' ? 'admin_dashboard.report_by_month' : 'admin_dashboard.report_by_day')}
					</h4>
					<div className="zt-admin-dashboard__report-scroll">
						<table className="zt-admin-dashboard__report-table">
							<thead>
								<tr>
									<th>{t(unit === 'month' ? 'admin_dashboard.report_col_month' : 'admin_dashboard.report_col_day')}</th>
									<th className="zt-admin-dashboard__report-cell--wide">{t('admin_dashboard.report_people')}</th>
									<th className="zt-admin-dashboard__report-cell--num">{t('admin_dashboard.spark_legend_members')}</th>
									<th className="zt-admin-dashboard__report-cell--num">{t('admin_dashboard.report_anon')}</th>
									<th className="zt-admin-dashboard__report-cell--num">{t('admin_dashboard.report_active_time')}</th>
									<th className="zt-admin-dashboard__report-cell--num">{t('admin_dashboard.report_col_solves')}</th>
									<th className="zt-admin-dashboard__report-cell--num">{t('admin_dashboard.report_col_signups')}</th>
								</tr>
							</thead>
							<tbody>
								{rows.map((r) => {
									const target = drillTarget(data.period, r.key);
									const width = maxTotal > 0 ? Math.max(r.total > 0 ? 2 : 0, Math.round((r.total / maxTotal) * 100)) : 0;
									return (
										<tr
											key={r.key}
											className="zt-admin-dashboard__report-row--link"
											{...(target ? rowLinkProps(() => onDrill(target)) : {})}
										>
											<th scope="row">
												{rowLabel(r.key, i18n.language)}
												{r.key === busiest?.key && <span className="zt-admin-dashboard__report-tag">{t('admin_dashboard.report_busiest_tag')}</span>}
											</th>
											<td className="zt-admin-dashboard__report-cell--wide">
												<span className="zt-admin-dashboard__report-count">
													<span className="zt-admin-dashboard__report-bar" aria-hidden="true">
														<span className="zt-admin-dashboard__report-bar-fill" style={{width: `${width}%`}} />
													</span>
													<span className="zt-admin-dashboard__report-num">{num.format(r.total)}</span>
												</span>
											</td>
											<td className="zt-admin-dashboard__report-cell--num">{num.format(r.members)}</td>
											<td className="zt-admin-dashboard__report-cell--num">{num.format(r.anon)}</td>
											<td className="zt-admin-dashboard__report-cell--num">{formatMinutes(r.member_minutes, t)}</td>
											<td
												className={`zt-admin-dashboard__report-cell--num${r.key === busiestSolves?.key ? ' zt-admin-dashboard__report-cell--peak' : ''}`}
											>
												{num.format(r.solves)}
											</td>
											<td className="zt-admin-dashboard__report-cell--num">{num.format(r.signups)}</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
					<div className="zt-admin-dashboard__report-notes">
						<p>{t(unit === 'month' ? 'admin_dashboard.report_drill_month' : 'admin_dashboard.report_drill_day')}</p>
					</div>
				</section>
			)}

			<section className="zt-admin-dashboard__report-block">
				<h4 className="zt-admin-dashboard__report-subtitle">{t('admin_dashboard.report_top_members')}</h4>
				{data.top_members.length === 0 ? (
					<div className="zt-admin-dashboard__table-empty">{t('admin_dashboard.no_active_users')}</div>
				) : (
					<>
						{data.top_members.length < data.members && (
							<p className="zt-admin-dashboard__report-lead">{t('admin_dashboard.rows_truncated', {count: data.top_members.length})}</p>
						)}
						<div className="zt-admin-dashboard__report-scroll">
							<table className="zt-admin-dashboard__report-table">
								<thead>
									<tr>
										<th className="zt-admin-dashboard__report-cell--rank">#</th>
										<th>{t('admin_dashboard.tbl_user')}</th>
										<th className="zt-admin-dashboard__report-cell--num">{t('admin_dashboard.tbl_active_time')}</th>
										{data.period !== 'day' && <th className="zt-admin-dashboard__report-cell--num">{t('admin_dashboard.report_col_active_days')}</th>}
									</tr>
								</thead>
								<tbody>
									{data.top_members.map((row, i) => (
										<tr key={row.user.id} className="zt-admin-dashboard__report-row--link" {...rowLinkProps(() => onUser(row.user.id))}>
											<td className="zt-admin-dashboard__report-cell--rank">{i + 1}</td>
											<th scope="row">
												<span className="zt-admin-dashboard__table-user">
													<AvatarImage user={row.user as any} tiny />
													<span className="zt-admin-dashboard__table-username">{row.user.username}</span>
												</span>
											</th>
											<td className="zt-admin-dashboard__report-cell--num">{formatMinutes(row.active_minutes, t)}</td>
											{data.period !== 'day' && <td className="zt-admin-dashboard__report-cell--num">{num.format(row.active_days)}</td>}
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</>
				)}
			</section>
		</>
	);
}
