import React from 'react';
import {gql} from '@apollo/client';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import {useHistory} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {ChatCircleText, Gift} from 'phosphor-react';
import {gqlMutate, gqlQuery} from '../../api';
import Button from '../../common/button/Button';
import Switch from '../../common/switch/Switch';
import IconButton from '../../common/icon_button/IconButton';
import AvatarImage from '../../common/avatar/avatar_image/AvatarImage';
import {openDirectMessage} from '../../../util/chat-bubbles';
import {countryName} from '../../../util/country-name';
import {toastError, toastSuccess, toastSuccessWithAction} from '../../../util/toast';
import {openManageUser} from '../manage_user/manage_user_util';
import '../users/AdminUsers.scss';
import '../pro_users/AdminProUsers.scss';

dayjs.extend(relativeTime);

const ADMIN_REGULAR_SOLVERS_QUERY = gql`
	query AdminRegularSolvers($hidePro: Boolean) {
		adminRegularSolvers(hidePro: $hidePro) {
			active_days
			solve_count
			last_solve_at
			user {
				id
				username
				join_country
				is_pro
				is_premium
				pro_gift_offered_at
				profile {
					pfp_image {
						id
						storage_path
					}
				}
			}
		}
	}
`;

const SEND_PRO_GIFT_OFFER_MUTATION = gql`
	mutation AdminSendProGiftOffer($userId: String!) {
		adminSendProGiftOffer(userId: $userId) {
			id
		}
	}
`;

const SET_HIDDEN_MUTATION = gql`
	mutation SetRegularSolverHidden($userId: String!, $hidden: Boolean!) {
		setRegularSolverHidden(userId: $userId, hidden: $hidden)
	}
`;

/** The server's REGULAR_SOLVER_MIN_DAYS: the bar for the Pro gift (owner, 2026-12-29). */
const MIN_DAYS = 15;
const PAGE_SIZE = 50;

interface Row {
	/** Days in a row, up to today or yesterday. */
	active_days: number;
	solve_count: number;
	last_solve_at: string;
	user: {
		id: string;
		username: string;
		join_country: string;
		is_pro: boolean;
		is_premium: boolean;
		pro_gift_offered_at?: string | null;
		profile?: any;
	};
}

/**
 * Members who solve every day, for the owner to write to (owner, 2026-12-09: the 3-month
 * Pro gifts). The longest streak first, then the most solves in it; those already holding
 * Pro are hidden unless asked for, those taken off the list stay off.
 */
export default function AdminRegularSolvers() {
	const {t, i18n} = useTranslation();
	const history = useHistory();
	const [hidePro, setHidePro] = React.useState(true);
	const [rows, setRows] = React.useState<Row[] | null>(null);
	const [failed, setFailed] = React.useState(false);
	const [page, setPage] = React.useState(0);
	// Offers sent from this page, so a row shows it without a refetch.
	const [offered, setOffered] = React.useState<Record<string, string>>({});
	const [sending, setSending] = React.useState<string | null>(null);
	// Taken off the list from this page, so an undo puts the row back in its place.
	const [hidden, setHidden] = React.useState<Record<string, boolean>>({});
	const [reload, setReload] = React.useState(0);
	// The undo is pressed later, when the list may have been fetched again without the row.
	const latestRows = React.useRef(rows);
	latestRows.current = rows;

	React.useEffect(() => {
		let cancelled = false;
		setRows(null);
		setFailed(false);
		setPage(0);
		gqlQuery<{adminRegularSolvers: Row[]}>(ADMIN_REGULAR_SOLVERS_QUERY, {hidePro}, 'no-cache')
			.then((res) => {
				if (!cancelled) setRows(res.data.adminRegularSolvers || []);
			})
			.catch((err) => {
				console.error('regular solvers fetch failed:', err);
				if (!cancelled) setFailed(true);
			});
		return () => {
			cancelled = true;
		};
	}, [hidePro, reload]);

	// One press sends the Pro gift offer in the member's language (owner, 2026-12-09).
	async function sendGiftOffer(user: Row['user']) {
		if (sending) return;
		setSending(user.id);
		try {
			await gqlMutate(SEND_PRO_GIFT_OFFER_MUTATION, {userId: user.id});
			setOffered((prev) => ({...prev, [user.id]: new Date().toISOString()}));
			toastSuccess(t('admin_regular_solvers.gift_sent_toast', {username: user.username}));
		} catch (err: any) {
			console.error('pro gift offer failed:', err);
			toastError(err?.message || t('admin_regular_solvers.gift_failed'));
		} finally {
			setSending(null);
		}
	}

	async function changeHidden(user: Row['user'], hide: boolean) {
		setHidden((prev) => ({...prev, [user.id]: hide}));
		try {
			await gqlMutate(SET_HIDDEN_MUTATION, {userId: user.id, hidden: hide});
			if (hide) {
				toastSuccessWithAction(
					t('admin_regular_solvers.removed_toast', {username: user.username}),
					t('admin_regular_solvers.undo'),
					() => changeHidden(user, false)
				);
			} else if (!latestRows.current?.some((row) => row.user.id === user.id)) {
				setReload((n) => n + 1);
			}
		} catch (err: any) {
			console.error('regular solver list change failed:', err);
			setHidden((prev) => ({...prev, [user.id]: !hide}));
			toastError(err?.message || t('admin_regular_solvers.remove_failed'));
		}
	}

	const all = (rows || []).filter((row) => !hidden[row.user.id]);
	const pageCount = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
	const safePage = Math.min(page, pageCount - 1);
	const pageRows = all.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
	const colCount = 8;

	let body: React.ReactNode;
	if (failed || !rows || pageRows.length === 0) {
		const key = failed ? 'failed' : !rows ? 'loading' : 'empty';
		body = (
			<tr>
				<td colSpan={colCount} className="zt-admin-pro-users__state">
					{t(`admin_regular_solvers.${key}`, {min: MIN_DAYS})}
				</td>
			</tr>
		);
	} else {
		body = pageRows.map((row) => {
			const {user} = row;
			const tier = user.is_premium ? 'Premium' : user.is_pro ? 'Pro' : 'Basic';
			const offeredAt = offered[user.id] || user.pro_gift_offered_at;
			return (
				<tr key={user.id} className="zt-admin-users__row" onClick={() => openManageUser(history, user.id)}>
					<td className="zt-admin-users__cell zt-admin-users__cell--user">
						<div className="zt-admin-users__user-info">
							<div className="zt-admin-users__avatar-wrapper">
								<AvatarImage user={user as any} profile={user.profile} />
							</div>
							<div className="zt-admin-users__user-details">
								<div className="zt-admin-users__username">{user.username}</div>
							</div>
						</div>
					</td>
					<td className="zt-admin-users__cell">{countryName(user.join_country || '', i18n.language)}</td>
					<td className="zt-admin-users__cell">
						<span className="zt-admin-pro-users__tag">{tier}</span>
					</td>
					<td className="zt-admin-users__cell">
						<div className="zt-admin-users__date-main">
							{t('admin_regular_solvers.streak', {count: row.active_days})}
						</div>
					</td>
					<td className="zt-admin-users__cell">
						<div className="zt-admin-users__date-main">{row.solve_count}</div>
					</td>
					<td className="zt-admin-users__cell zt-admin-users__cell--date">
						<div className="zt-admin-users__date-main">{dayjs(row.last_solve_at).format('DD MMM YYYY')}</div>
						<div className="zt-admin-users__date-sub">{dayjs(row.last_solve_at).fromNow()}</div>
					</td>
					<td className="zt-admin-users__cell" onClick={(e) => e.stopPropagation()}>
						{offeredAt ? (
							<>
								<div className="zt-admin-users__date-main">{t('admin_regular_solvers.gift_sent')}</div>
								<div className="zt-admin-users__date-sub">{dayjs(offeredAt).fromNow()}</div>
							</>
						) : user.is_pro || user.is_premium ? (
							<span className="zt-admin-pro-users__muted">-</span>
						) : (
							<Button
								small
								primary
								icon={<Gift weight="bold" />}
								text={t('admin_regular_solvers.send_gift')}
								loading={sending === user.id}
								disabled={!!sending && sending !== user.id}
								onClick={() => sendGiftOffer(user)}
							/>
						)}
					</td>
					<td className="zt-admin-users__cell" onClick={(e) => e.stopPropagation()}>
						<div className="zt-admin-pro-users__actions">
							<IconButton
								icon={<ChatCircleText weight="bold" />}
								label={t('admin_dashboard.send_message')}
								size="sm"
								variant="ghost"
								onClick={() => openDirectMessage(history, user)}
							/>
							<Button
								small
								gray
								noMargin
								text={t('admin_regular_solvers.remove')}
								onClick={() => changeHidden(user, true)}
							/>
						</div>
					</td>
				</tr>
			);
		});
	}

	return (
		<div className="zt-admin-users zt-admin-pro-users zt-admin-pro-users--dense">
			<div className="zt-admin-users__container">
				<div className="zt-admin-pro-users__toolbar">
					<div className="zt-admin-pro-users__total">{t('admin_regular_solvers.hint', {min: MIN_DAYS})}</div>
					<label className="zt-admin-pro-users__filter">
						<span>{t('admin_regular_solvers.hide_pro')}</span>
						<Switch on={hidePro} onChange={setHidePro} />
					</label>
					{rows && <div className="zt-admin-pro-users__total">{t('admin_regular_solvers.count', {count: all.length})}</div>}
				</div>

				<div className="zt-admin-users__table-wrapper">
					<table className="zt-admin-users__table">
						<thead>
							<tr className="zt-admin-users__header-row">
								<th className="zt-admin-users__header-cell">{t('admin_regular_solvers.col_user')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_regular_solvers.col_country')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_regular_solvers.col_tier')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_regular_solvers.col_days')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_regular_solvers.col_solves')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_regular_solvers.col_last')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_regular_solvers.col_gift')}</th>
								<th className="zt-admin-users__header-cell" />
							</tr>
						</thead>
						<tbody>{body}</tbody>
					</table>
				</div>

				{all.length > PAGE_SIZE && (
					<div className="zt-admin-users__pagination">
						<Button small text={t('admin_pro_users.prev')} disabled={safePage === 0} onClick={() => setPage(safePage - 1)} />
						<span className="zt-admin-users__pagination-info">
							{safePage * PAGE_SIZE + 1}-{safePage * PAGE_SIZE + pageRows.length} / {all.length}
						</span>
						<Button
							small
							text={t('admin_pro_users.next')}
							disabled={safePage >= pageCount - 1}
							onClick={() => setPage(safePage + 1)}
						/>
					</div>
				)}
			</div>
		</div>
	);
}
