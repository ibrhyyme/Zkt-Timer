/** StudyBar: under the case table, always in sight. The selected cases, "Add to set" and Start. */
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
	onClear: () => void;
	onStart: () => void;
}

export default function StudyBar({cards, onClear, onStart}: Props) {
	const {t} = useTranslation();
	const reduxDispatch = useDispatch();
	const signedIn = !!useMe();
	const phone = useIsMobile();
	const count = cards.length;
	const start = t('trainer.cases.start');

	return (
		<div className={b('study')}>
			<div className={b('study-count')}>
				<span role="status">{count ? t('trainer.sets.selected_count', {count}) : t('trainer.cases.none')}</span>
				{count ? (
					<button type="button" className={b('link')} onClick={onClear}>
						{t('trainer.deselect_all')}
					</button>
				) : null}
			</div>
			{signedIn && count ? (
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
					text={count ? `${start} (${count})` : start}
					disabled={!count}
					onClick={onStart}
				/>
			</div>
		</div>
	);
}
