import React from 'react';
import {gql} from '@apollo/client';
import {useDispatch} from 'react-redux';
import {useHistory} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {ArrowClockwise} from 'phosphor-react';
import {gqlQuery} from '../../api';
import AvatarImage from '../../common/avatar/avatar_image/AvatarImage';
import Button from '../../common/button/Button';
import {closeModal} from '../../../actions/general';
import {openManageUser} from '../manage_user/manage_user_util';
import {ReportPeriod, periodRange} from '../../../../shared/util/report_period';
import {periodLabel} from './report_format';
import {rowLinkProps} from './row_link';

/** A calendar period, or every solve ever. */
export type SolverScope = {period: ReportPeriod; date: string} | 'all';

const TOP_SOLVERS_QUERY = gql`
	query AdminTopSolvers($from: String, $to: String) {
		adminTopSolvers(from: $from, to: $to) {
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
				solves
				done_in_range
			}
			total_solvers
			total_solves
		}
	}
`;

interface TopSolverRow {
	user: {id: string; username: string; is_pro: boolean; profile?: any};
	solves: number;
	done_in_range: number;
}

interface TopSolversResult {
	rows: TopSolverRow[];
	total_solvers: number;
	total_solves: number;
}

interface Props {
	/** null: the report shows a view with no single period (one month across years). */
	scope: SolverScope | null;
}

/**
 * Who made the timer solves of a period, most first. A solve counts on the day it
 * reached the server, as on the solve cards; "added later" is the part done before the
 * period (an import or a late sync), which explains a day that looks too busy.
 */
export default function TopSolversPanel({scope}: Props) {
	const {t, i18n} = useTranslation();
	const dispatch = useDispatch();
	const history = useHistory();
	const [result, setResult] = React.useState<TopSolversResult | null>(null);
	const [loading, setLoading] = React.useState(false);
	const [failed, setFailed] = React.useState(false);
	const [attempt, setAttempt] = React.useState(0);
	const scopeKey = scope === null ? 'none' : scope === 'all' ? 'all' : `${scope.period}:${scope.date}`;
	const num = React.useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language]);

	React.useEffect(() => {
		if (scope === null) return undefined;
		let cancelled = false;
		const range = scope === 'all' ? {} : periodRange(scope.period, scope.date);
		setLoading(true);
		setFailed(false);
		gqlQuery<{adminTopSolvers: TopSolversResult}>(TOP_SOLVERS_QUERY, range, 'no-cache')
			.then((res) => {
				if (!cancelled) setResult(res.data.adminTopSolvers);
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
		// scopeKey stands for scope: a new object with the same period must not refetch.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [scopeKey, attempt]);

	const label =
		scope === null ? null : scope === 'all' ? t('admin_dashboard.report_period_all') : periodLabel(scope.period, scope.date, i18n.language);
	const ranged = scope !== null && scope !== 'all';

	function openUser(id: string) {
		dispatch(closeModal());
		openManageUser(history, id);
	}

	let body: React.ReactNode;
	if (scope === null) {
		body = <div className="zt-admin-dashboard__table-empty">{t('admin_dashboard.top_solvers_pick_year')}</div>;
	} else if (failed) {
		body = (
			<div className="zt-admin-dashboard__table-empty">
				<p>{t('admin_dashboard.load_failed')}</p>
				<Button text={t('admin_dashboard.refresh')} icon={<ArrowClockwise weight="bold" />} small onClick={() => setAttempt((n) => n + 1)} />
			</div>
		);
	} else if (loading || !result) {
		body = <div className="zt-admin-dashboard__table-loading">{t('admin_dashboard.loading')}</div>;
	} else if (result.rows.length === 0) {
		body = <div className="zt-admin-dashboard__table-empty">{t('admin_dashboard.top_solvers_empty')}</div>;
	} else {
		const max = result.rows[0].solves;
		const anyLater = ranged && result.rows.some((r) => r.solves > r.done_in_range);
		body = (
			<>
				<p className="zt-admin-dashboard__report-lead">
					{t('admin_dashboard.top_solvers_summary', {
						solvers: num.format(result.total_solvers),
						solves: num.format(result.total_solves),
					})}
					{result.rows.length < result.total_solvers && ` · ${t('admin_dashboard.top_solvers_listed', {count: result.rows.length})}`}
				</p>
				<div className="zt-admin-dashboard__report-scroll">
					<table className="zt-admin-dashboard__report-table">
						<thead>
							<tr>
								<th className="zt-admin-dashboard__report-cell--rank">#</th>
								<th>{t('admin_dashboard.tbl_user')}</th>
								<th className="zt-admin-dashboard__report-cell--wide">{t('admin_dashboard.report_col_solves')}</th>
								{ranged && <th className="zt-admin-dashboard__report-cell--num">{t('admin_dashboard.top_solvers_col_later')}</th>}
							</tr>
						</thead>
						<tbody>
							{result.rows.map((row, i) => {
								const later = row.solves - row.done_in_range;
								const width = max > 0 ? Math.max(2, Math.round((row.solves / max) * 100)) : 0;
								return (
									<tr
										key={row.user.id}
										className="zt-admin-dashboard__report-row--link"
										{...rowLinkProps(() => openUser(row.user.id))}
									>
										<td className="zt-admin-dashboard__report-cell--rank">{i + 1}</td>
										<th scope="row">
											<span className="zt-admin-dashboard__table-user">
												<AvatarImage user={row.user as any} tiny />
												<span className="zt-admin-dashboard__table-username">{row.user.username}</span>
											</span>
										</th>
										<td className="zt-admin-dashboard__report-cell--wide">
											<span className="zt-admin-dashboard__report-count">
												<span className="zt-admin-dashboard__report-bar" aria-hidden="true">
													<span className="zt-admin-dashboard__report-bar-fill" style={{width: `${width}%`}} />
												</span>
												<span className="zt-admin-dashboard__report-num">{num.format(row.solves)}</span>
											</span>
										</td>
										{ranged && (
											<td className="zt-admin-dashboard__report-cell--num">
												{later > 0 ? num.format(later) : <span className="zt-admin-dashboard__report-muted">-</span>}
											</td>
										)}
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
				{anyLater && (
					<div className="zt-admin-dashboard__report-notes">
						<p>{t('admin_dashboard.top_solvers_later_note')}</p>
					</div>
				)}
			</>
		);
	}

	return (
		<section className="zt-admin-dashboard__report-block">
			<h4 className="zt-admin-dashboard__report-subtitle">
				{t('admin_dashboard.top_solvers_title')}
				{label && <span className="zt-admin-dashboard__report-subtitle-scope">{label}</span>}
			</h4>
			{body}
		</section>
	);
}
