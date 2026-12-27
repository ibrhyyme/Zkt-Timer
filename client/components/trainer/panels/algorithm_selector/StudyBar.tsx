/**
 * StudyBar: under the case table, always in sight. The selected cases, "Add to set" and Start. On a
 * set's page nothing selected means the whole set, and its cases are in a set already.
 */
import React from 'react';
import {useDispatch} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {Play, Plus} from 'phosphor-react';
import block from '../../../../styles/bem';
import Button from '../../../common/button/Button';
import {useMe} from '../../../../util/hooks/useMe';
import {useIsMobile} from '../../../../util/hooks/useIsMobile';
import {openAddToSet} from '../../sets/AddToSetSheet';
import {toAddItems} from '../../sets/add_items';
import type {CheckedAlgorithm} from '../../types';

const b = block('trainer-cases');

interface Props {
	cards: CheckedAlgorithm[];
	/** How many algorithms the set has, on a set's page. */
	whole?: number;
	onClear: () => void;
	onStart: () => void;
}

export default function StudyBar({cards, whole, onClear, onStart}: Props) {
	const {t} = useTranslation();
	const reduxDispatch = useDispatch();
	const signedIn = !!useMe();
	const phone = useIsMobile();
	const count = cards.length;
	const starts = count || whole || 0;
	const start = t('trainer.cases.start');
	const none = whole ? t('trainer.sets.whole_set') : t('trainer.cases.none');

	return (
		<div className={b('study')}>
			<div className={b('study-count')}>
				<span role="status">{count ? t('trainer.sets.selected_count', {count}) : none}</span>
				{count ? (
					<button type="button" className={b('link')} onClick={onClear}>
						{t('trainer.deselect_all')}
					</button>
				) : whole ? (
					<span className={b('study-whole')}>{t('trainer.sets.count', {count: whole})}</span>
				) : null}
			</div>
			{signedIn && count && !whole ? (
				<Button
					iconFirst
					icon={<Plus weight="bold" />}
					text={phone ? undefined : t('trainer.sets.add_to.button')}
					title={t('trainer.sets.add_to.button')}
					onClick={() => openAddToSet(reduxDispatch, t, toAddItems(cards))}
				/>
			) : null}
			<div className={b('study-start')}>
				<Button
					primary
					fullWidth
					iconFirst
					icon={<Play weight="fill" />}
					text={starts ? `${start} (${starts})` : start}
					disabled={!starts}
					onClick={onStart}
				/>
			</div>
		</div>
	);
}
