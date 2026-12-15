import React from 'react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import {Link} from 'react-router-dom';
import {useQuery} from '@apollo/client';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import {gqlMutateTyped} from '../../api';
import {
	AdminClientCrashGroupsDocument,
	AdminClientSessionDaysDocument,
	AdminDeleteClientCrashGroupDocument,
} from '../../../@types/generated/graphql';
import './AdminCrashes.scss';

dayjs.extend(relativeTime);

export const b = block('admin-crashes');

/** "99.4%" of sessions without a crash over the last `days` days, or null without data. */
function crashFreeRate(rows: Array<{sessions?: number; crashed_sessions?: number}>, days: number) {
	const slice = rows.slice(0, days);
	const sessions = slice.reduce((sum, r) => sum + (r.sessions || 0), 0);
	const crashed = slice.reduce((sum, r) => sum + (r.crashed_sessions || 0), 0);
	if (!sessions) return null;
	return {rate: (1 - Math.min(crashed, sessions) / sessions) * 100, sessions, crashed};
}

function RateCard({label, value}: {label: string; value: ReturnType<typeof crashFreeRate>}) {
	const {t} = useTranslation();
	return (
		<div className={b('stat')}>
			<span className={b('stat-label')}>{label}</span>
			<span className={b('stat-value')}>{value ? `${value.rate.toFixed(2)}%` : '-'}</span>
			<span className={b('stat-sub')}>
				{value ? t('admin_crashes.sessions_sub', {sessions: value.sessions, crashed: value.crashed}) : t('admin_crashes.no_sessions')}
			</span>
		</div>
	);
}

/**
 * /admin/crashes: client error groups from our own reporting (POST /api/client-crash),
 * the ones that reach the most members first, plus the crash-free session rate from
 * the activity heartbeat. A row opens /admin/crashes/:groupId; its delete button clears a fixed
 * group from the list (if the error comes back it opens a new group and mails again).
 */
export default function AdminCrashes() {
	const {t} = useTranslation();
	const groupsQuery = useQuery(AdminClientCrashGroupsDocument, {fetchPolicy: 'cache-and-network'});
	const daysQuery = useQuery(AdminClientSessionDaysDocument, {variables: {days: 30}, fetchPolicy: 'cache-and-network'});
	const groups = groupsQuery.data?.adminClientCrashGroups ?? [];
	const days = daysQuery.data?.adminClientSessionDays ?? [];

	let state: string | null = null;
	if (groupsQuery.error) state = t('admin_crashes.failed');
	else if (groupsQuery.loading && !groups.length) state = t('admin_crashes.loading');
	else if (!groups.length) state = t('admin_crashes.empty');

	async function remove(id: string) {
		await gqlMutateTyped(AdminDeleteClientCrashGroupDocument, {id});
		await groupsQuery.refetch();
	}

	return (
		<div className={b()}>
			<div className={b('stats')}>
				<RateCard label={t('admin_crashes.crash_free_7')} value={crashFreeRate(days, 7)} />
				<RateCard label={t('admin_crashes.crash_free_30')} value={crashFreeRate(days, 30)} />
			</div>
			<p className={b('hint')}>{t('admin_crashes.hint')}</p>

			<div className={b('table-wrap')}>
				<table className={b('table')}>
					<thead>
						<tr>
							<th className={b('head')}>{t('admin_crashes.col_error')}</th>
							<th className={b('head', {num: true})}>{t('admin_crashes.col_users')}</th>
							<th className={b('head', {num: true})}>{t('admin_crashes.col_reports')}</th>
							<th className={b('head')}>{t('admin_crashes.col_platforms')}</th>
							<th className={b('head')}>{t('admin_crashes.col_last_seen')}</th>
							<th className={b('head')} aria-label={t('admin_crashes.delete')} />
						</tr>
					</thead>
					<tbody>
						{state ? (
							<tr>
								<td colSpan={6} className={b('state')}>
									{state}
								</td>
							</tr>
						) : (
							groups.map((g) => (
								<tr key={g.id} className={b('row')}>
									<td className={b('cell', {error: true})}>
										<Link to={`/admin/crashes/${g.id}`} className={b('link')}>
											{g.fatal && <span className={b('tag', {fatal: true})}>{t('admin_crashes.fatal')}</span>}
											{g.message}
										</Link>
										{g.top_frame && <span className={b('frame')}>{g.top_frame}</span>}
									</td>
									<td className={b('cell', {num: true})}>{g.user_count}</td>
									<td className={b('cell', {num: true})}>{g.count}</td>
									<td className={b('cell')}>{g.platforms.map((p) => `${p.key} ${p.count}`).join(', ')}</td>
									<td className={b('cell', {time: true})}>
										<span className={b('time-main')}>{dayjs(g.last_seen_at).format('DD MMM YYYY HH:mm')}</span>
										<span className={b('time-sub')}>{dayjs(g.last_seen_at).fromNow()}</span>
									</td>
									<td className={b('cell', {action: true})}>
										<Button
											text={t('admin_crashes.delete')}
											small
											danger
											confirmModalProps={{
												title: t('admin_crashes.delete'),
												description: t('admin_crashes.delete_description'),
												buttonText: t('admin_crashes.delete'),
												hideInput: true,
												triggerAction: () => remove(g.id),
											}}
										/>
									</td>
								</tr>
							))
						)}
					</tbody>
				</table>
			</div>
		</div>
	);
}
