import React, {useEffect, useState} from 'react';
import './CompetitionProGifts.scss';
import {useDispatch} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {ListBullets, LockSimple, LockSimpleOpen, Plus, Trash} from 'phosphor-react';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import ConfirmModal from '../../common/confirm_modal/ConfirmModal';
import {openModal} from '../../../actions/general';
import {gqlMutate, gqlQuery} from '../../api';
import {toastError} from '../../../util/toast';
import {DELETE_WCA_GIFT, GET_WCA_GIFTS, SET_WCA_GIFT_OPEN, WcaGiftCampaign, wcaGiftErrorKey} from './wca_gift_api';
import WcaGiftCreateModal from './WcaGiftCreateModal';
import WcaGiftManageModal from './WcaGiftManageModal';

const b = block('competition-pro-gifts');

// Admin > Promo > WCA: Pro for everyone registered at a WCA competition, plus the printed
// cards for families and staff. The hand-out is server/services/wca_pro_gift.ts.
export default function WcaProGifts() {
	const {t, i18n} = useTranslation();
	const dispatch = useDispatch();
	const [campaigns, setCampaigns] = useState<WcaGiftCampaign[]>([]);
	const [loading, setLoading] = useState(true);

	async function load() {
		try {
			const res = await gqlQuery(GET_WCA_GIFTS);
			setCampaigns(res?.data?.wcaProGiftCampaigns || []);
		} catch (e) {
			toastError(t(wcaGiftErrorKey(e)));
		} finally {
			setLoading(false);
		}
	}

	useEffect(() => {
		load();
	}, []);

	// Competition days are calendar dates, stored as UTC midnight.
	function formatDay(value: string) {
		return new Date(value).toLocaleDateString(i18n.language, {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC',
		});
	}

	function statusText(c: WcaGiftCampaign) {
		if (c.is_open) return t('admin_wca_gift.status_open');
		return new Date(c.closes_at) <= new Date()
			? t('admin_competition_gift.status_done')
			: t('admin_wca_gift.status_closed');
	}

	function openCreate() {
		dispatch(
			openModal(<WcaGiftCreateModal />, {
				title: t('admin_wca_gift.modal_title'),
				width: 520,
				onComplete: load,
			})
		);
	}

	function openManage(c: WcaGiftCampaign) {
		dispatch(
			openModal(<WcaGiftManageModal campaign={c} onChange={load} />, {
				title: c.competition_name,
				width: 760,
			})
		);
	}

	async function setOpen(c: WcaGiftCampaign, open: boolean) {
		try {
			await gqlMutate(SET_WCA_GIFT_OPEN, {campaignId: c.id, open});
		} catch (e) {
			toastError(t(wcaGiftErrorKey(e)));
		}
		load();
	}

	function handleDelete(c: WcaGiftCampaign) {
		dispatch(
			openModal(
				<ConfirmModal
					buttonText={t('admin_competition_gift.delete_confirm_button')}
					hideInput
					triggerAction={async () => {
						try {
							await gqlMutate(DELETE_WCA_GIFT, {campaignId: c.id});
						} catch (e) {
							toastError(t(wcaGiftErrorKey(e)));
						}
						load();
					}}
				/>,
				{
					title: t('admin_competition_gift.delete_confirm_title'),
					description: t('admin_wca_gift.delete_confirm_desc', {name: c.competition_name}),
					compact: true,
					width: 420,
				}
			)
		);
	}

	function action(label: string, icon: React.ReactElement, onClick: () => void, danger = false) {
		return (
			<button type="button" className={b('action', {delete: danger})} onClick={onClick} title={label} aria-label={label}>
				{icon}
			</button>
		);
	}

	return (
		<div className={b()}>
			<div className={b('header')}>
				<div>
					<h2 className={b('title')}>{t('admin_wca_gift.title')}</h2>
					<p className={b('subtitle')}>{t('admin_wca_gift.subtitle')}</p>
				</div>
				<Button
					primary
					text={t('admin_competition_gift.create_button')}
					icon={<Plus weight="bold" />}
					onClick={openCreate}
				/>
			</div>

			{loading ? (
				<p className={b('empty')}>{t('admin_competition_gift.loading')}</p>
			) : campaigns.length === 0 ? (
				<p className={b('empty')}>{t('admin_competition_gift.empty')}</p>
			) : (
				<div className={b('table')}>
					<div className={b('row', {head: true, wca: true})}>
						<span>{t('admin_competition_gift.table_competition')}</span>
						<span>{t('admin_competition_gift.table_date')}</span>
						<span>{t('admin_competition_gift.table_status')}</span>
						<span>{t('admin_wca_gift.table_given')}</span>
						<span>{t('admin_wca_gift.family')}</span>
						<span>{t('admin_wca_gift.staff')}</span>
						<span>{t('admin_competition_gift.table_actions')}</span>
					</div>
					{campaigns.map((c) => {
						const over = new Date(c.closes_at) <= new Date();
						const untouched = c.granted_count + c.waiting_count + c.skipped_count + c.family_used + c.staff_used === 0;
						return (
							<div key={c.id} className={b('row', {wca: true})}>
								<span className={b('name')}>{c.competition_name}</span>
								<span>{formatDay(c.start_date)}</span>
								<span className={b('status', {[c.is_open ? 'processing' : 'done']: true})}>{statusText(c)}</span>
								<span>
									{c.granted_count} / {c.registered_count}
								</span>
								<span>
									{c.family_used} / {c.family_codes}
								</span>
								<span>
									{c.staff_used} / {c.staff_codes}
								</span>
								<span className={b('actions')}>
									{action(t('admin_wca_gift.manage_button'), <ListBullets weight="bold" />, () => openManage(c))}
									{!over &&
										(c.is_open
											? action(t('admin_wca_gift.close_button'), <LockSimple weight="bold" />, () =>
													setOpen(c, false)
											  )
											: action(t('admin_wca_gift.open_button'), <LockSimpleOpen weight="bold" />, () =>
													setOpen(c, true)
											  ))}
									{untouched &&
										action(
											t('admin_competition_gift.delete_button'),
											<Trash weight="bold" />,
											() => handleDelete(c),
											true
										)}
								</span>
							</div>
						);
					})}
				</div>
			)}
		</div>
	);
}
