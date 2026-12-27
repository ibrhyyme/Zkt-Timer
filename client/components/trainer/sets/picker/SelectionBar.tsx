/**
 * The picker's bottom bar and its selection list (trainer-sets 5.5).
 *
 * The bar sits above the safe area and, with the keyboard open, above the keyboard (the picker
 * lifts it). Tapping the count opens the list of picked cases grouped by
 * category, where a row can be taken out again. "Add to set" is off while offline.
 */
import React from 'react';
import {useTranslation} from 'react-i18next';
import {CaretDown, CaretUp, WifiSlash, X} from 'phosphor-react';
import block from '../../../../styles/bem';
import Button from '../../../common/button/Button';
import {groupSelection, type PickerSelectionItem} from './picker_model';

const b = block('alg-sets');
const frame = block('trainer-cases');

interface SelectionPanelProps {
	items: PickerSelectionItem[];
	onRemove: (key: string) => void;
}

export function SelectionPanel({items, onRemove}: SelectionPanelProps) {
	const {t} = useTranslation();
	return (
		<section className={b('picked')} aria-label={t('trainer.sets.picker.selected_title')}>
			{groupSelection(items).map((group) => (
				<div key={group.category}>
					<h3 className={b('picked-category')}>{group.category}</h3>
					<ul className={b('picked-rows')}>
						{group.items.map((item) => (
							<li key={item.key} className={b('picked-row')}>
								<span className={b('picked-name')}>{item.case_name}</span>
								<code className={b('picked-alg')}>{item.algorithm}</code>
								<button
									type="button"
									className={b('icon-button')}
									onClick={() => onRemove(item.key)}
									aria-label={`${item.case_name}: ${t('trainer.sets.picker.remove')}`}
									title={t('trainer.sets.picker.remove')}
								>
									<X size={16} weight="bold" aria-hidden="true" />
								</button>
							</li>
						))}
					</ul>
				</div>
			))}
		</section>
	);
}

interface SelectionBarProps {
	count: number;
	panelOpen: boolean;
	onTogglePanel: () => void;
	onClear: () => void;
	onAdd: () => void;
	adding: boolean;
	online: boolean;
	/** The user tried to pick past the 500 row limit. */
	limitHit: boolean;
}

export function SelectionBar({count, panelOpen, onTogglePanel, onClear, onAdd, adding, online, limitHit}: SelectionBarProps) {
	const {t} = useTranslation();
	const offline = online ? undefined : t('trainer.sets.offline_needed');
	const note = offline ?? (limitHit ? t('trainer.sets.limit_items') : null);
	const Caret = panelOpen ? CaretDown : CaretUp;

	return (
		<>
			{note ? (
				<p className={b('banner', {warning: limitHit && online})} role="status">
					{offline ? <WifiSlash size={16} weight="bold" aria-hidden="true" /> : null}
					{note}
				</p>
			) : null}
			{count ? (
				<div className={frame('study')}>
					<div className={frame('study-count')}>
						<button type="button" className={b('picked-toggle')} onClick={onTogglePanel} aria-expanded={panelOpen}>
							{t('trainer.sets.selected_count', {count})}
							<Caret size={12} weight="bold" aria-hidden="true" />
						</button>
						<button type="button" className={frame('link')} onClick={onClear} disabled={adding}>
							{t('trainer.deselect_all')}
						</button>
					</div>
					<div className={frame('study-start')}>
						<Button
							primary
							fullWidth
							text={`${t('trainer.sets.add_to.button')} (${count})`}
							onClick={onAdd}
							loading={adding}
							disabled={!online || adding}
							title={offline}
						/>
					</div>
				</div>
			) : null}
		</>
	);
}
