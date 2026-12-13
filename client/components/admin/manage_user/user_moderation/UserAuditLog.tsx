import React from 'react';
import {gql, useQuery} from '@apollo/client';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import block from '../../../../styles/bem';
import {NO_CACHE} from '../../../api';
import {getDateFromNow, getLongDate} from '../../../../util/dates';
import Empty from '../../../common/empty/Empty';
import Button from '../../../common/button/Button';
import {DetailValue, parseAuditDetails} from '../../audit_log/audit_details';

const b = block('manage-user');

const USER_AUDIT_LOG = gql`
	query adminUserAuditLog($targetUserId: String, $page: Int) {
		adminAuditLog(targetUserId: $targetUserId, page: $page) {
			hasMore
			items {
				id
				action
				details
				created_at
				actor {
					id
					username
				}
			}
		}
	}
`;

interface AuditItem {
	id: string;
	action: string;
	details?: string | null;
	created_at: string;
	actor?: {id: string; username?: string | null} | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T/;

/** Every admin action taken on this member, newest first, 50 at a time. */
export default function UserAuditLog({userId}: {userId: string}) {
	const {t} = useTranslation();
	const [page, setPage] = React.useState(0);
	const [items, setItems] = React.useState<AuditItem[]>([]);

	const {data, loading} = useQuery<{adminAuditLog: {hasMore: boolean; items: AuditItem[]}}>(USER_AUDIT_LOG, {
		variables: {targetUserId: userId, page},
		fetchPolicy: NO_CACHE,
	});

	React.useEffect(() => {
		const next = data?.adminAuditLog?.items;
		if (!next) return;
		setItems((prev) => (page === 0 ? next : [...prev, ...next.filter((n) => !prev.some((p) => p.id === n.id))]));
	}, [data, page]);

	function show(v: DetailValue | undefined): string {
		if (v === null || v === undefined || v === '') return '-';
		if (typeof v === 'boolean') return v ? t('admin_audit.yes') : t('admin_audit.no');
		if (typeof v === 'string' && ISO_DATE.test(v)) return getLongDate(v);
		return String(v);
	}

	function detailText(json?: string | null): string {
		return parseAuditDetails(json)
			.map((row) => {
				const label = t(`admin_audit.detail_${row.key}`, {defaultValue: row.key});
				const value = 'value' in row ? show(row.value) : `${show(row.from)} → ${show(row.to)}`;
				return `${label}: ${value}`;
			})
			.join(' · ');
	}

	return (
		<section className={b('log', {wide: true})}>
			<h3 className={b('log-title')}>{t('admin_users.manage_user.audit_title')}</h3>
			{items.length === 0 ? (
				loading ? null : <Empty text={t('admin_users.manage_user.no_records')} />
			) : (
				<ul className={b('log-list')}>
					{items.map((item) => {
						const details = detailText(item.details);
						return (
							<li key={item.id} className={b('log-item')}>
								<div className={b('log-head')}>
									<span className={b('log-reason')}>
										{t(`admin_audit.action_${item.action}`, {defaultValue: item.action})}
									</span>
								</div>
								{details ? <div className={b('log-detail')}>{details}</div> : null}
								<div className={b('log-meta')}>
									<span title={getLongDate(item.created_at)}>{getDateFromNow(item.created_at)}</span>
									{item.actor?.username ? (
										<Link to={`/user/${item.actor.username}`}>{item.actor.username}</Link>
									) : (
										<span>{t('admin_audit.deleted_admin')}</span>
									)}
								</div>
							</li>
						);
					})}
				</ul>
			)}
			{data?.adminAuditLog?.hasMore ? (
				<Button small text={t('admin_users.manage_user.load_more')} loading={loading} onClick={() => setPage(page + 1)} />
			) : null}
		</section>
	);
}
