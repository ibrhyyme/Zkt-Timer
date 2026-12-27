/** SetOrder: the owner puts the set's algorithms in order, with the arrows or by dragging. */
import React, {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {ArrowDown, ArrowUp} from 'phosphor-react';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import {trainerAlgText} from '../../../util/trainer/set_queue';
import {caseTitle} from '../../../util/trainer/case_rows';
import CaseThumb from '../menu/CaseThumb';
import {SetFrame} from './parts';
import {moveId, moveIdTo} from './set_ui';
import type {AlgSetItemData} from '../../../lib/alg_sets/types';

const b = block('alg-sets');
const frame = block('trainer-cases');

interface Props {
	/** In the set's order. */
	items: AlgSetItemData[];
	saving: boolean;
	onSave: (ids: string[]) => void;
	onCancel: () => void;
}

export default function SetOrder({items, saving, onSave, onCancel}: Props) {
	const {t} = useTranslation();
	const [ids, setIds] = useState(() => items.map((item) => item.id));
	const [dragId, setDragId] = useState<string | null>(null);
	const byId = new Map(items.map((item) => [item.id, item]));

	const arrow = (id: string, delta: number, disabled: boolean) => (
		<button
			type="button"
			className={b('icon-button')}
			disabled={disabled}
			onClick={() => setIds(moveId(ids, id, delta))}
			aria-label={t(delta < 0 ? 'trainer.sets.move_up' : 'trainer.sets.move_down')}
		>
			{delta < 0 ? <ArrowUp size={18} weight="bold" /> : <ArrowDown size={18} weight="bold" />}
		</button>
	);

	return (
		<SetFrame
			footer={
				<div className={frame('study')}>
					<p className={b('order-hint')}>{t('trainer.sets.reorder_hint')}</p>
					<Button gray text={t('trainer.sets.cancel')} onClick={onCancel} disabled={saving} />
					<Button primary text={t('trainer.sets.done')} loading={saving} disabled={saving} onClick={() => onSave(ids)} />
				</div>
			}
		>
			<ol className={b('order')}>
				{ids.map((id, index) => {
					const item = byId.get(id)!;
					return (
						<li
							key={id}
							className={b('order-row', {dragging: dragId === id})}
							draggable
							onDragStart={() => setDragId(id)}
							onDragOver={(e) => e.preventDefault()}
							onDrop={(e) => {
								e.preventDefault();
								if (dragId) setIds(moveIdTo(ids, dragId, id));
								setDragId(null);
							}}
							onDragEnd={() => setDragId(null)}
						>
							<CaseThumb
								info={{category: item.category, algorithm: trainerAlgText(item.algorithm)}}
								className={b('order-pic')}
							/>
							<span className={b('order-name')}>
								{caseTitle(item.case_name, t)}
								<span className={b('order-category')}>{item.category}</span>
							</span>
							{arrow(id, -1, index === 0)}
							{arrow(id, 1, index === ids.length - 1)}
						</li>
					);
				})}
			</ol>
		</SetFrame>
	);
}
