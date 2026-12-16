import React, {useState} from 'react';
import './CompetitionProGifts.scss';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import {IModalProps} from '../../common/modal/Modal';
import {gqlMutate} from '../../api';
import {toastError, toastSuccess} from '../../../util/toast';
import {CARD_DEFAULTS, CREATE_WCA_GIFT, wcaGiftErrorKey} from './wca_gift_api';

const b = block('competition-gift-modal');

type NumberField = 'days' | 'family_count' | 'family_days' | 'staff_count' | 'staff_days';

export default function WcaGiftCreateModal(props: IModalProps) {
	const {t} = useTranslation();
	const [competition, setCompetition] = useState('');
	const [numbers, setNumbers] = useState<Record<NumberField, string>>({
		days: '90',
		family_count: String(CARD_DEFAULTS.family.count),
		family_days: String(CARD_DEFAULTS.family.days),
		staff_count: String(CARD_DEFAULTS.staff.count),
		staff_days: String(CARD_DEFAULTS.staff.days),
	});
	const [saving, setSaving] = useState(false);

	async function submit(e: React.FormEvent) {
		e.preventDefault();
		if (saving) return;
		setSaving(true);
		try {
			// An emptied field goes out as 0 and the server names the limit.
			const asInts = Object.fromEntries(Object.entries(numbers).map(([k, v]) => [k, parseInt(v, 10) || 0]));
			await gqlMutate(CREATE_WCA_GIFT, {input: {competition: competition.trim(), ...asInts}});
			toastSuccess(t('admin_competition_gift.save_success'));
			props.onComplete?.();
		} catch (err) {
			toastError(t(wcaGiftErrorKey(err)));
			setSaving(false);
		}
	}

	function numberInput(field: NumberField, label: string, min: number, max: number) {
		return (
			<div className={b('field')}>
				<label className={b('label')} htmlFor={`wca-gift-${field}`}>
					{label}
				</label>
				<input
					id={`wca-gift-${field}`}
					type="number"
					min={min}
					max={max}
					className={b('input')}
					value={numbers[field]}
					onChange={(e) => setNumbers({...numbers, [field]: e.target.value})}
				/>
			</div>
		);
	}

	const days = t('admin_competition_gift.col_days');
	const count = t('admin_wca_gift.count_label');
	const family = t('admin_wca_gift.family');
	const staff = t('admin_wca_gift.staff');

	return (
		<form className={b()} onSubmit={submit} noValidate>
			<div className={b('field')}>
				<label className={b('label')} htmlFor="wca-gift-competition">
					{t('admin_wca_gift.competition_label')}
				</label>
				<input
					id="wca-gift-competition"
					className={b('input')}
					value={competition}
					onChange={(e) => setCompetition(e.target.value)}
					placeholder="https://www.worldcubeassociation.org/competitions/..."
					autoComplete="off"
					spellCheck={false}
				/>
			</div>

			{numberInput('days', `${t('admin_wca_gift.competitors')}: ${days}`, 1, 365)}
			<div className={b('days')}>
				{numberInput('family_count', `${family}: ${count}`, 0, 200)}
				{numberInput('family_days', `${family}: ${days}`, 1, 365)}
				{numberInput('staff_count', `${staff}: ${count}`, 0, 200)}
				{numberInput('staff_days', `${staff}: ${days}`, 1, 365)}
			</div>

			<div className={b('rules')}>
				<p className={b('rules-title')}>{t('admin_competition_gift.rules_title')}</p>
				<ul>
					<li>{t('admin_wca_gift.rule_now')}</li>
					<li>{t('admin_competition_gift.rule_once')}</li>
					<li>{t('admin_wca_gift.rule_longer')}</li>
					<li>{t('admin_competition_gift.rule_store')}</li>
					<li>{t('admin_wca_gift.rule_close')}</li>
				</ul>
			</div>

			<Button
				primary
				large
				fullWidth
				type="submit"
				text={t('admin_competition_gift.submit')}
				loading={saving}
				disabled={saving || !competition.trim()}
			/>
		</form>
	);
}
