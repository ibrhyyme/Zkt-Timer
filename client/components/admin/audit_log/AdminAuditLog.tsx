import React from 'react';
import './AdminAuditLog.scss';
import {gql} from '@apollo/client';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import {gqlQueryTyped} from '../../api';
import Button from '../../common/button/Button';
import SelectMenu from '../../common/select_menu/SelectMenu';
import {ADMIN_AUDIT_ACTIONS} from '../../../../shared/admin_audit';
import {DetailRow, DetailValue, parseAuditDetails} from './audit_details';

dayjs.extend(relativeTime);

const b = block('admin-audit');
const PAGE_SIZE = 50; // ADMIN_AUDIT_PAGE_SIZE on the server
const ALL = 'all';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T/;

const ADMIN_AUDIT_LOG_QUERY = gql`
	query AdminAuditLogPage($action: String, $page: Int) {
		adminAuditLog(action: $action, page: $page) {
			total
			hasMore
			items {
				id
				action
				target_user_id
				target_label
				details
				created_at
				actor {
					id
					username
				}
				target {
					id
					username
				}
			}
		}
	}
`;

interface AuditEntry {
	id: string;
	action: string;
	target_user_id?: string | null;
	target_label: string;
	details?: string | null;
	created_at: string;
	actor?: {id: string; username?: string | null} | null;
	target?: {id: string; username?: string | null} | null;
}

function DetailList({rows}: {rows: DetailRow[]}) {
	const {t} = useTranslation();

	function show(v: DetailValue | undefined): string {
		if (v === null || v === undefined || v === '') return '-';
		if (typeof v === 'boolean') return v ? t('admin_audit.yes') : t('admin_audit.no');
		if (typeof v === 'string' && ISO_DATE.test(v)) return dayjs(v).format('DD MMM YYYY HH:mm');
		return String(v);
	}

	if (!rows.length) return <span className={b('muted')}>-</span>;
	return (
		<dl className={b('details')}>
			{rows.map((row) => (
				<div key={row.key} className={b('detail')}>
					<dt>{t(`admin_audit.detail_${row.key}`, {defaultValue: row.key})}</dt>
					<dd>{'value' in row ? show(row.value) : `${show(row.from)} → ${show(row.to)}`}</dd>
				</div>
			))}
		</dl>
	);
}

function AuditRow({entry}: {entry: AuditEntry}) {
	const {t} = useTranslation();
	const targetName = entry.target?.username || entry.target_label;

	return (
		<tr className={b('row')}>
			<td className={b('cell', {time: true})} data-label={t('admin_audit.col_time')}>
				<span className={b('time-main')}>{dayjs(entry.created_at).format('DD MMM YYYY HH:mm')}</span>
				<span className={b('time-sub')}>{dayjs(entry.created_at).fromNow()}</span>
			</td>
			<td className={b('cell')} data-label={t('admin_audit.col_admin')}>
				{entry.actor ? (
					<Link to={`/admin/users/${entry.actor.id}`} className={b('link')}>
						{entry.actor.username}
					</Link>
				) : (
					<span className={b('muted')}>{t('admin_audit.deleted_admin')}</span>
				)}
			</td>
			<td className={b('cell')} data-label={t('admin_audit.col_action')}>
				<span className={b('action')}>
					{t(`admin_audit.action_${entry.action}`, {defaultValue: entry.action})}
				</span>
			</td>
			<td className={b('cell', {target: true})} data-label={t('admin_audit.col_target')}>
				{entry.target ? (
					<Link to={`/admin/users/${entry.target.id}`} className={b('link')}>
						{targetName}
					</Link>
				) : (
					<span>{targetName || '-'}</span>
				)}
			</td>
			<td className={b('cell')} data-label={t('admin_audit.col_details')}>
				<DetailList rows={parseAuditDetails(entry.details)} />
			</td>
		</tr>
	);
}

export default function AdminAuditLog() {
	const {t} = useTranslation();
	const [action, setAction] = React.useState(ALL);
	const [page, setPage] = React.useState(0);
	const [entries, setEntries] = React.useState<AuditEntry[]>([]);
	const [total, setTotal] = React.useState(0);
	const [loading, setLoading] = React.useState(true);
	const [failed, setFailed] = React.useState(false);
	const requestId = React.useRef(0);

	React.useEffect(() => {
		const id = ++requestId.current;
		setLoading(true);
		setFailed(false);
		gqlQueryTyped(
			ADMIN_AUDIT_LOG_QUERY,
			{action: action === ALL ? undefined : action, page},
			{fetchPolicy: 'network-only'}
		)
			.then((res: any) => {
				if (id !== requestId.current) return;
				setEntries(res.data?.adminAuditLog?.items ?? []);
				setTotal(res.data?.adminAuditLog?.total ?? 0);
			})
			.catch((err) => {
				if (id !== requestId.current) return;
				console.error('[AdminAuditLog] load failed', err);
				setFailed(true);
			})
			.finally(() => {
				if (id === requestId.current) setLoading(false);
			});
	}, [action, page]);

	const options = [
		{value: ALL, label: t('admin_audit.all_actions')},
		...ADMIN_AUDIT_ACTIONS.map((a) => ({value: a, label: t(`admin_audit.action_${a}`)})),
	];
	const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
	const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
	const to = page * PAGE_SIZE + entries.length;

	let state: string | null = null;
	if (failed) state = t('admin_audit.failed');
	else if (loading && entries.length === 0) state = t('admin_audit.loading');
	else if (!loading && entries.length === 0) state = t('admin_audit.empty');

	return (
		<div className={b()}>
			<div className={b('toolbar')}>
				<SelectMenu
					ariaLabel={t('admin_audit.filter_action')}
					value={action}
					options={options}
					onChange={(v) => {
						setAction(v);
						setPage(0);
					}}
				/>
				<span className={b('total')} aria-live="polite">
					{loading ? t('admin_audit.loading') : t('admin_audit.total', {count: total})}
				</span>
			</div>

			<div className={b('table-wrap')}>
				<table className={b('table')}>
					<thead>
						<tr>
							<th className={b('head')}>{t('admin_audit.col_time')}</th>
							<th className={b('head')}>{t('admin_audit.col_admin')}</th>
							<th className={b('head')}>{t('admin_audit.col_action')}</th>
							<th className={b('head')}>{t('admin_audit.col_target')}</th>
							<th className={b('head')}>{t('admin_audit.col_details')}</th>
						</tr>
					</thead>
					<tbody>
						{state ? (
							<tr>
								<td colSpan={5} className={b('state')}>
									{state}
								</td>
							</tr>
						) : (
							entries.map((entry) => <AuditRow key={entry.id} entry={entry} />)
						)}
					</tbody>
				</table>
			</div>

			{total > 0 && (
				<div className={b('pager')}>
					<span className={b('range')}>{t('admin_audit.range', {from, to, total})}</span>
					<div className={b('pager-controls')}>
						<Button small text={t('admin_audit.prev')} disabled={page === 0 || loading} onClick={() => setPage(page - 1)} />
						<span className={b('range')}>{t('admin_audit.page', {page: page + 1, pages: pageCount})}</span>
						<Button
							small
							text={t('admin_audit.next')}
							disabled={page >= pageCount - 1 || loading}
							onClick={() => setPage(page + 1)}
						/>
					</div>
				</div>
			)}
		</div>
	);
}
