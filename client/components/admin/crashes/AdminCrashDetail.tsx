import React from 'react';
import dayjs from 'dayjs';
import {Link, useHistory, useParams} from 'react-router-dom';
import {useQuery} from '@apollo/client';
import {useTranslation} from 'react-i18next';
import Button from '../../common/button/Button';
import {gqlMutateTyped} from '../../api';
import {AdminClientCrashGroupDocument, AdminDeleteClientCrashGroupDocument} from '../../../@types/generated/graphql';
import {b} from './AdminCrashes';

function Counts({title, rows}: {title: string; rows: Array<{key?: string; count?: number}>}) {
	return (
		<div className={b('counts')}>
			<span className={b('stat-label')}>{title}</span>
			<ul>
				{rows.map((r) => (
					<li key={r.key}>
						<span>{r.key}</span>
						<span className={b('count')}>{r.count}</span>
					</li>
				))}
			</ul>
		</div>
	);
}

/** "-4.2 s", "-3 min": how long before the error. */
function before(ms: number): string {
	if (ms < 60_000) return `-${(ms / 1000).toFixed(1)} s`;
	if (ms < 3_600_000) return `-${Math.round(ms / 60_000)} min`;
	return `-${Math.round(ms / 3_600_000)} h`;
}

/** /admin/crashes/:groupId: one error group with its mapped stack and the members it reached. */
export default function AdminCrashDetail() {
	const {t} = useTranslation();
	const history = useHistory();
	const {groupId} = useParams<{groupId: string}>();
	const {data, loading, error} = useQuery(AdminClientCrashGroupDocument, {
		variables: {id: groupId},
		fetchPolicy: 'cache-and-network',
	});
	const g = data?.adminClientCrashGroup;

	async function remove() {
		await gqlMutateTyped(AdminDeleteClientCrashGroupDocument, {id: groupId});
		history.push('/admin/crashes');
	}

	if (!g) {
		let state = t('admin_crashes.not_found');
		if (error) state = t('admin_crashes.failed');
		else if (loading) state = t('admin_crashes.loading');
		return (
			<div className={b()}>
				<Link to="/admin/crashes" className={b('back')}>
					{t('admin_crashes.back')}
				</Link>
				<p className={b('state')}>{state}</p>
			</div>
		);
	}

	const fmt = (d: any) => dayjs(d).format('DD MMM YYYY HH:mm');

	return (
		<div className={b()}>
			<Link to="/admin/crashes" className={b('back')}>
				{t('admin_crashes.back')}
			</Link>

			<h2 className={b('title')}>
				{g.fatal && <span className={b('tag', {fatal: true})}>{t('admin_crashes.fatal')}</span>}
				{g.message}
			</h2>
			{g.top_frame && <span className={b('frame')}>{g.top_frame}</span>}

			<dl className={b('meta')}>
				<div>
					<dt>{t('admin_crashes.col_users')}</dt>
					<dd>{g.user_count}</dd>
				</div>
				<div>
					<dt>{t('admin_crashes.col_reports')}</dt>
					<dd>{g.count}</dd>
				</div>
				<div>
					<dt>{t('admin_crashes.first_seen')}</dt>
					<dd>{fmt(g.first_seen_at)}</dd>
				</div>
				<div>
					<dt>{t('admin_crashes.col_last_seen')}</dt>
					<dd>{fmt(g.last_seen_at)}</dd>
				</div>
				<div>
					<dt>{t('admin_crashes.page')}</dt>
					<dd>{g.sample_path || '-'}</dd>
				</div>
				<div>
					<dt>{t('admin_crashes.release')}</dt>
					<dd>{g.sample_release || '-'}</dd>
				</div>
			</dl>

			<div className={b('distribution')}>
				<Counts title={t('admin_crashes.col_platforms')} rows={g.platforms} />
				<Counts title={t('admin_crashes.browsers')} rows={g.browsers} />
				<Counts title={t('admin_crashes.os')} rows={g.os} />
			</div>

			{g.sample_steps?.length > 0 && (
				<>
					<h3 className={b('section')}>{t('admin_crashes.steps')}</h3>
					<div className={b('table-wrap')}>
						<table className={b('table')}>
							<tbody>
								{g.sample_steps.map((step, i) => (
									<tr key={i} className={b('row')}>
										<td className={b('cell', {num: true, time: true})}>{before(step.ms_before)}</td>
										<td className={b('cell')}>{t(`admin_crashes.step_${step.type}`)}</td>
										<td className={b('cell', {step: true})}>
											{step.text}
											{step.times > 1 && ` ×${step.times}`}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</>
			)}

			<h3 className={b('section')}>{t('admin_crashes.stack')}</h3>
			{!g.resolved_stack && <p className={b('hint')}>{t('admin_crashes.unresolved')}</p>}
			<pre className={b('stack')}>{g.resolved_stack || g.sample_stack || '-'}</pre>

			{g.component_stack && (
				<>
					<h3 className={b('section')}>{t('admin_crashes.component_stack')}</h3>
					<pre className={b('stack')}>{g.component_stack.trim()}</pre>
				</>
			)}

			{g.resolved_stack && (
				<details className={b('raw')}>
					<summary>{t('admin_crashes.raw_stack')}</summary>
					<pre className={b('stack')}>{g.sample_stack}</pre>
				</details>
			)}

			<h3 className={b('section')}>{t('admin_crashes.users')}</h3>
			<div className={b('table-wrap')}>
				<table className={b('table')}>
					<thead>
						<tr>
							<th className={b('head')}>{t('admin_crashes.member')}</th>
							<th className={b('head', {num: true})}>{t('admin_crashes.col_reports')}</th>
							<th className={b('head')}>{t('admin_crashes.first_seen')}</th>
							<th className={b('head')}>{t('admin_crashes.col_last_seen')}</th>
						</tr>
					</thead>
					<tbody>
						{g.users.length === 0 ? (
							<tr>
								<td colSpan={4} className={b('state')}>
									{t('admin_crashes.no_users')}
								</td>
							</tr>
						) : (
							g.users.map((u) => (
								<tr key={u.user_id} className={b('row')}>
									<td className={b('cell')}>
										<Link to={`/admin/users/${u.user_id}`} className={b('link')}>
											{u.username || u.user_id}
										</Link>
									</td>
									<td className={b('cell', {num: true})}>{u.count}</td>
									<td className={b('cell', {time: true})}>{fmt(u.first_seen_at)}</td>
									<td className={b('cell', {time: true})}>{fmt(u.last_seen_at)}</td>
								</tr>
							))
						)}
					</tbody>
				</table>
			</div>

			<div className={b('actions')}>
				<Button
					text={t('admin_crashes.delete')}
					danger
					confirmModalProps={{
						title: t('admin_crashes.delete'),
						description: t('admin_crashes.delete_description'),
						buttonText: t('admin_crashes.delete'),
						hideInput: true,
						triggerAction: remove,
					}}
				/>
			</div>
		</div>
	);
}
