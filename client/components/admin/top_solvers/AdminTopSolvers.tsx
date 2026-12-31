import React from 'react';
import {gql} from '@apollo/client';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import {useHistory} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {ChatCircleText, Gift} from 'phosphor-react';
import {gqlMutate, gqlQuery} from '../../api';
import Button from '../../common/button/Button';
import ChoiceGroup from '../../common/choice_group/ChoiceGroup';
import Switch from '../../common/switch/Switch';
import IconButton from '../../common/icon_button/IconButton';
import AvatarImage from '../../common/avatar/avatar_image/AvatarImage';
import {openDirectMessage} from '../../../util/chat-bubbles';
import {countryName} from '../../../util/country-name';
import {toastError, toastSuccess, toastSuccessWithAction} from '../../../util/toast';
import {openManageUser} from '../manage_user/manage_user_util';
import {formatMinutes, istanbulTodayKey, periodLabel} from '../dashboard/report_format';
import {shiftPeriod} from '../../../../shared/util/report_period';
import '../users/AdminUsers.scss';
import '../pro_users/AdminProUsers.scss';

dayjs.extend(relativeTime);

const ADMIN_WEEKLY_TOP_SOLVERS_QUERY = gql`
	query AdminWeeklyTopSolvers($week: String!, $hidePro: Boolean) {
		adminWeeklyTopSolvers(week: $week, hidePro: $hidePro) {
			solve_count
			skipped_count
			solve_seconds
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

type Week = 'last' | 'this';

/** The running Istanbul week, by its Monday (YYYY-MM-DD). */
const runningWeek = () => shiftPeriod('week', istanbulTodayKey(), 0);

interface Row {
	solve_count: number;
	/** Solves of the week that did not count: imported, DNF, too fast, too close together. */
	skipped_count: number;
	solve_seconds: number;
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
 * The ten members with the most real solves of a week, for the owner's 3-month Pro gifts
 * (owner, 2026-12-31). Opens on last week; offers are sent from there only, because the
 * running week's ten still change. A solve made offline can still arrive after the week closed
 * and move the order, but whoever got the offer keeps their place (the server sees to it). Those already holding Pro
 * are hidden unless asked for; those taken off the list, or offered the gift for an earlier
 * week, do not come back, so every week brings new people.
 */
export default function AdminTopSolvers() {
	const {t, i18n} = useTranslation();
	const history = useHistory();
	const [week, setWeek] = React.useState<Week>('last');
	const [monday, setMonday] = React.useState(runningWeek);
	// The week on screen. The query asks for it by date, so the title and the rows cannot differ.
	const weekKey = week === 'last' ? shiftPeriod('week', monday, -1) : monday;
	const [hidePro, setHidePro] = React.useState(true);
	const [rows, setRows] = React.useState<Row[] | null>(null);
	const [failed, setFailed] = React.useState(false);
	// Offers sent from this page, so a row shows it without a refetch.
	const [offered, setOffered] = React.useState<Record<string, string>>({});
	const [sending, setSending] = React.useState<string | null>(null);
	// Taken off the list from this page, so an undo puts the row back in its place.
	const [hidden, setHidden] = React.useState<Record<string, boolean>>({});
	const [reload, setReload] = React.useState(0);
	// The undo is pressed later, when the list may have been fetched again without the row.
	const latestRows = React.useRef(rows);
	latestRows.current = rows;

	// A tab left open over Sunday midnight moves on to the new week.
	React.useEffect(() => {
		const timer = setInterval(() => setMonday(runningWeek()), 60 * 1000);
		return () => clearInterval(timer);
	}, []);

	React.useEffect(() => {
		let cancelled = false;
		setRows(null);
		setFailed(false);
		gqlQuery<{adminWeeklyTopSolvers: Row[]}>(ADMIN_WEEKLY_TOP_SOLVERS_QUERY, {week: weekKey, hidePro}, 'no-cache')
			.then((res) => {
				if (!cancelled) setRows(res.data.adminWeeklyTopSolvers || []);
			})
			.catch((err) => {
				console.error('top solvers fetch failed:', err);
				if (!cancelled) setFailed(true);
			});
		return () => {
			cancelled = true;
		};
	}, [weekKey, hidePro, reload]);

	// One press sends the Pro gift offer, in Turkish or English (owner, 2026-12-31).
	async function sendGiftOffer(user: Row['user']) {
		if (sending) return;
		// The week closed since the last check (a computer waking up): show the new list first.
		if (runningWeek() !== monday) {
			setMonday(runningWeek());
			return;
		}
		setSending(user.id);
		try {
			await gqlMutate(SEND_PRO_GIFT_OFFER_MUTATION, {userId: user.id});
			setOffered((prev) => ({...prev, [user.id]: new Date().toISOString()}));
			toastSuccess(t('admin_top_solvers.gift_sent_toast', {username: user.username}));
		} catch (err: any) {
			console.error('pro gift offer failed:', err);
			toastError(err?.message || t('admin_top_solvers.gift_failed'));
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
					t('admin_top_solvers.removed_toast', {username: user.username}),
					t('admin_top_solvers.undo'),
					() => changeHidden(user, false)
				);
				// The next member moves up, so the list stays ten long.
				setReload((n) => n + 1);
			} else if (!latestRows.current?.some((row) => row.user.id === user.id)) {
				setReload((n) => n + 1);
			}
		} catch (err: any) {
			console.error('top solver list change failed:', err);
			setHidden((prev) => ({...prev, [user.id]: !hide}));
			toastError(err?.message || t('admin_top_solvers.remove_failed'));
		}
	}

	const all = (rows || []).filter((row) => !hidden[row.user.id]);
	const colCount = 9;

	let body: React.ReactNode;
	if (failed || !rows || all.length === 0) {
		const key = failed ? 'failed' : !rows ? 'loading' : 'empty';
		body = (
			<tr>
				<td colSpan={colCount} className="zt-admin-pro-users__state">
					{t(`admin_top_solvers.${key}`)}
				</td>
			</tr>
		);
	} else {
		body = all.map((row, i) => {
			const {user} = row;
			const tier = user.is_premium ? 'Premium' : user.is_pro ? 'Pro' : 'Basic';
			const offeredAt = offered[user.id] || user.pro_gift_offered_at;
			return (
				<tr key={user.id} className="zt-admin-users__row" onClick={() => openManageUser(history, user.id)}>
					<td className="zt-admin-users__cell">{i + 1}</td>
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
						<div className="zt-admin-users__date-main">{row.solve_count}</div>
						{row.skipped_count > 0 && (
							<div className="zt-admin-users__date-sub">
								{t('admin_top_solvers.skipped', {count: row.skipped_count})}
							</div>
						)}
					</td>
					<td className="zt-admin-users__cell">
						<div className="zt-admin-users__date-main">
							{formatMinutes(Math.round(row.solve_seconds / 60), t)}
						</div>
					</td>
					<td className="zt-admin-users__cell zt-admin-users__cell--date">
						<div className="zt-admin-users__date-main">{dayjs(row.last_solve_at).format('DD MMM YYYY')}</div>
						<div className="zt-admin-users__date-sub">{dayjs(row.last_solve_at).fromNow()}</div>
					</td>
					<td className="zt-admin-users__cell" onClick={(e) => e.stopPropagation()}>
						{offeredAt ? (
							<>
								<div className="zt-admin-users__date-main">{t('admin_top_solvers.gift_sent')}</div>
								<div className="zt-admin-users__date-sub">{dayjs(offeredAt).fromNow()}</div>
							</>
						) : week === 'this' || user.is_pro || user.is_premium ? (
							<span className="zt-admin-pro-users__muted">-</span>
						) : (
							<Button
								small
								primary
								icon={<Gift weight="bold" />}
								text={t('admin_top_solvers.send_gift')}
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
								text={t('admin_top_solvers.remove')}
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
					<ChoiceGroup<Week>
						label={t('admin_top_solvers.week')}
						value={week}
						onChange={setWeek}
						options={[
							{value: 'last', label: t('admin_top_solvers.last_week')},
							{value: 'this', label: t('admin_top_solvers.this_week')},
						]}
					/>
					<div className="zt-admin-pro-users__total">{periodLabel('week', weekKey, i18n.language)}</div>
					<div className="zt-admin-pro-users__total">{t('admin_top_solvers.hint')}</div>
					<label className="zt-admin-pro-users__filter">
						<span>{t('admin_top_solvers.hide_pro')}</span>
						<Switch on={hidePro} onChange={setHidePro} />
					</label>
				</div>

				<div className="zt-admin-users__table-wrapper">
					<table className="zt-admin-users__table">
						<thead>
							<tr className="zt-admin-users__header-row">
								<th className="zt-admin-users__header-cell">#</th>
								<th className="zt-admin-users__header-cell">{t('admin_top_solvers.col_user')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_top_solvers.col_country')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_top_solvers.col_tier')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_top_solvers.col_solves')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_top_solvers.col_time')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_top_solvers.col_last')}</th>
								<th className="zt-admin-users__header-cell">{t('admin_top_solvers.col_gift')}</th>
								<th className="zt-admin-users__header-cell" />
							</tr>
						</thead>
						<tbody>{body}</tbody>
					</table>
				</div>
			</div>
		</div>
	);
}
