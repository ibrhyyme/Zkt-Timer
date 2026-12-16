import React, {useEffect, useState} from 'react';
import './CompetitionProGifts.scss';
import {useTranslation} from 'react-i18next';
import {FilePdf, Plus} from 'phosphor-react';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import {IModalProps} from '../../common/modal/Modal';
import {gqlMutate, gqlQuery} from '../../api';
import {buildGiftCardsPdf} from '../../../util/gift_cards_pdf';
import {saveFile} from '../../../util/save-file';
import {toastError, toastSuccess} from '../../../util/toast';
import {
	ADD_WCA_GIFT_CODES,
	CARD_DEFAULTS,
	GET_WCA_GIFT_DETAIL,
	GiftAudience,
	WcaGiftCampaign,
	WcaGiftCode,
	wcaGiftErrorKey,
	WcaGiftPerson,
} from './wca_gift_api';

const b = block('wca-gift-manage');

interface Props extends IModalProps {
	campaign: WcaGiftCampaign;
	onChange: () => void;
}

/** One WCA gift: its cards (print, add, who used which) and everyone it reached. */
export default function WcaGiftManageModal({campaign, onChange}: Props) {
	const {t, i18n} = useTranslation();
	const [codes, setCodes] = useState<WcaGiftCode[] | null>(null);
	const [people, setPeople] = useState<WcaGiftPerson[]>([]);
	const [adding, setAdding] = useState({
		family: {count: '10', days: String(CARD_DEFAULTS.family.days)},
		staff: {count: String(CARD_DEFAULTS.staff.count), days: String(CARD_DEFAULTS.staff.days)},
	});
	const [busy, setBusy] = useState<string | null>(null);

	async function load() {
		try {
			const res = await gqlQuery(GET_WCA_GIFT_DETAIL, {campaignId: campaign.id});
			setCodes(res?.data?.wcaProGiftCodes || []);
			setPeople(res?.data?.wcaProGifts || []);
		} catch (e) {
			toastError(t(wcaGiftErrorKey(e)));
			setCodes([]);
		}
	}

	useEffect(() => {
		load();
	}, [campaign.id]);

	async function downloadPdf(audience: GiftAudience, unused: WcaGiftCode[]) {
		setBusy(`pdf-${audience}`);
		try {
			const pdf = await buildGiftCardsPdf({
				competitionName: campaign.competition_name,
				audience,
				cards: unused,
				// The gift closes a day later than printed, so this day is whole in every time zone.
				useBy: audience === 'family' ? new Date(campaign.end_date) : null,
			});
			await saveFile(pdf.output('blob'), `${campaign.competition_id}-${audience}-cards.pdf`, 'application/pdf');
		} catch {
			toastError(t('admin_competition_gift.error_generic'));
		} finally {
			setBusy(null);
		}
	}

	async function addCodes(audience: GiftAudience) {
		setBusy(`add-${audience}`);
		try {
			await gqlMutate(ADD_WCA_GIFT_CODES, {
				campaignId: campaign.id,
				audience,
				count: parseInt(adding[audience].count, 10) || 0,
				days: parseInt(adding[audience].days, 10) || 0,
			});
			toastSuccess(t('admin_wca_gift.add_success'));
			await load();
			onChange();
		} catch (e) {
			toastError(t(wcaGiftErrorKey(e)));
		} finally {
			setBusy(null);
		}
	}

	function personStatus(p: WcaGiftPerson) {
		const base = t(`admin_competition_gift.gift_${p.status}`);
		if (p.status !== 'skipped' || !p.skip_reason) return base;
		const reason =
			p.skip_reason === 'longer' ? t('admin_wca_gift.skip_longer') : t(`admin_competition_gift.skip_${p.skip_reason}`);
		return `${base} (${reason})`;
	}

	function formatDate(value?: string | null) {
		if (!value) return '';
		return new Date(value).toLocaleDateString(i18n.language, {day: 'numeric', month: 'short', year: 'numeric'});
	}

	if (codes === null) return <p className={b('note')}>{t('admin_competition_gift.loading')}</p>;

	function cardGroup(audience: GiftAudience) {
		const group = codes!.filter((c) => c.audience === audience);
		const unused = group.filter((c) => !c.used);
		// Family cards stop with the gift; staff cards go on.
		const printable = unused.length > 0 && (audience === 'staff' || campaign.is_open);
		const form = adding[audience];
		const setForm = (patch: Partial<typeof form>) => setAdding({...adding, [audience]: {...form, ...patch}});
		const name = t(`admin_wca_gift.${audience}`);

		return (
			<section className={b('section')} key={audience}>
				<div className={b('section-head')}>
					<h3 className={b('section-title')}>{name}</h3>
					<span className={b('note')}>
						{t('admin_wca_gift.used_of', {used: group.length - unused.length, total: group.length})}
					</span>
					<Button
						gray
						small
						noMargin
						icon={<FilePdf weight="bold" />}
						text={t('admin_wca_gift.pdf_button', {n: unused.length})}
						loading={busy === `pdf-${audience}`}
						disabled={!!busy || !printable}
						onClick={() => downloadPdf(audience, unused)}
					/>
				</div>
				{group.length > 0 && (
					<ul className={b('codes')}>
						{group.map((c) => (
							<li key={c.code} className={b('code', {used: c.used})}>
								<span className={b('code-text')}>{c.code}</span>
								{c.used && <span>{c.used_by || t('admin_competition_gift.no_account')}</span>}
							</li>
						))}
					</ul>
				)}
				{campaign.is_open && (
					<div className={b('add')}>
						<label className={b('add-field')}>
							{t('admin_wca_gift.count_label')}
							<input
								type="number"
								min={1}
								max={200}
								className={b('input')}
								value={form.count}
								onChange={(e) => setForm({count: e.target.value})}
							/>
						</label>
						<label className={b('add-field')}>
							{t('admin_competition_gift.col_days')}
							<input
								type="number"
								min={1}
								max={365}
								className={b('input')}
								value={form.days}
								onChange={(e) => setForm({days: e.target.value})}
							/>
						</label>
						<Button
							gray
							noMargin
							icon={<Plus weight="bold" />}
							text={t('admin_wca_gift.add_button')}
							loading={busy === `add-${audience}`}
							disabled={!!busy}
							onClick={() => addCodes(audience)}
						/>
					</div>
				)}
			</section>
		);
	}

	return (
		<div className={b()}>
			<p className={b('note')}>{t('admin_wca_gift.pdf_hint')}</p>
			{cardGroup('family')}
			{cardGroup('staff')}

			<section className={b('section')}>
				<div className={b('section-head')}>
					<h3 className={b('section-title')}>{t('admin_wca_gift.people_title')}</h3>
					<span className={b('note')}>
						{t('admin_wca_gift.people_count', {given: campaign.granted_count, registered: campaign.registered_count})}
					</span>
				</div>
				{people.length === 0 ? (
					<p className={b('note')}>{t('admin_wca_gift.people_empty')}</p>
				) : (
					people.map((p) => (
						<div key={p.id} className={b('person')}>
							<span className={b('person-name')}>{p.username || t('admin_competition_gift.no_account')}</span>
							<span>{p.wca_id || ''}</span>
							<span>{personStatus(p)}</span>
							<span>{formatDate(p.pro_until)}</span>
						</div>
					))
				)}
			</section>
		</div>
	);
}
