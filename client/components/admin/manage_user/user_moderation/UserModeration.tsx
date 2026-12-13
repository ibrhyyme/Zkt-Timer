import React from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import block from '../../../../styles/bem';
import {getDateFromNow, getLongDate} from '../../../../util/dates';
import Empty from '../../../common/empty/Empty';
import {ManagedUser} from '../manage_user_query';
import UserAuditLog from './UserAuditLog';

const b = block('manage-user');

interface Props {
	user: ManagedUser;
}

function ByUser({user}: {user?: {id: string; username: string} | null}) {
	if (!user?.username) return null;
	return <Link to={`/user/${user.username}`}>{user.username}</Link>;
}

/** Bans, the reports filed about this member, how many they filed themselves, and the admin actions taken on them. */
export default function UserModeration(props: Props) {
	const {user} = props;
	const {t} = useTranslation('translation', {keyPrefix: 'admin_users.manage_user'});

	const bans = user.bans || [];
	const reports = user.reports_for || [];

	return (
		<div className={b('grid')}>
			<section className={b('log')}>
				<h3 className={b('log-title')}>{t('bans_title')}</h3>
				{bans.length === 0 ? (
					<Empty text={t('no_records')} />
				) : (
					<ul className={b('log-list')}>
						{bans.map((ban) => (
							<li key={ban.id} className={b('log-item')}>
								<div className={b('log-head')}>
									<span className={b('log-reason')}>{ban.reason || '—'}</span>
									<span className={b('log-state', {on: ban.active})}>
										{ban.active ? t('ban_active') : t('ban_lifted')}
									</span>
								</div>
								<div className={b('log-meta')}>
									<span>{ban.forever ? t('forever') : t('ban_until', {date: getLongDate(ban.banned_until)})}</span>
									<span title={getLongDate(ban.created_at)}>{getDateFromNow(ban.created_at)}</span>
									<ByUser user={ban.created_by} />
								</div>
							</li>
						))}
					</ul>
				)}
			</section>

			<section className={b('log')}>
				<h3 className={b('log-title')}>
					{t('reports_about_title')}
					<span className={b('log-count')}>
						{t('reports_created_count', {count: user.summary?.reports_created ?? 0})}
					</span>
				</h3>
				{reports.length === 0 ? (
					<Empty text={t('no_records')} />
				) : (
					<ul className={b('log-list')}>
						{reports.map((report) => (
							<li key={report.id} className={b('log-item')}>
								<div className={b('log-head')}>
									<span className={b('log-reason')}>{report.reason || '—'}</span>
									<span className={b('log-state', {on: !report.resolved_at})}>
										{report.resolved_at ? t('report_resolved') : t('report_open')}
									</span>
								</div>
								<div className={b('log-meta')}>
									<span title={getLongDate(report.created_at)}>{getDateFromNow(report.created_at)}</span>
									<ByUser user={report.created_by} />
								</div>
							</li>
						))}
					</ul>
				)}
			</section>

			<UserAuditLog userId={user.id} />
		</div>
	);
}
