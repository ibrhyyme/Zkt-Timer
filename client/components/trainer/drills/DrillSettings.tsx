/** A practice's own settings: how many, which cases, and for endless F2L which slots are open. */
import React from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import ChoiceGroup from '../../common/choice_group/ChoiceGroup';
import {DRILL_TARGETS} from '../../../util/trainer/drills/types';
import type {F2LSlot} from '../../../util/trainer/case_rows';
import type {DrillMode} from '../types';
import {ENDLESS_SET} from './drill_modes';
import type {DrillCases, DrillChoices} from './drill_settings';
import './Drill.scss';

const b = block('trainer-drill');

/** As they lie on a cube seen from above, the front at the bottom. */
const SLOTS: F2LSlot[] = ['back_left', 'back_right', 'front_left', 'front_right'];

const CASES: {value: DrillCases; label: string}[] = [
	{value: 'learned', label: 'trainer.cases.learned'},
	{value: 'all', label: 'trainer.f2l_slot_all'},
];

export interface DrillSettingsProps {
	/** Without one: the settings of every practice. */
	mode?: DrillMode;
	settings: DrillChoices;
	onChange: (settings: DrillChoices) => void;
}

export default function DrillSettings({mode, settings, onChange}: DrillSettingsProps) {
	const {t} = useTranslation();
	const f2l = mode === 'endless-f2l';
	const flow = mode === 'oll-to-pll';
	const {target, openSlots, cases} = settings;
	const targetName = t('trainer.drill.target');
	const casesName = t('trainer.drill.cases');

	const toggle = (slot: F2LSlot) => {
		const open = SLOTS.filter((other) => (other === slot) !== openSlots.includes(other));
		if (open.length) onChange({...settings, openSlots: open});
	};

	return (
		<div className={b('settings')}>
			{/* A set is chosen case by case on its page. */}
			{!f2l && !flow && mode !== ENDLESS_SET && (
				<>
					<p className={b('setting-name')}>{casesName}</p>
					<ChoiceGroup
						label={casesName}
						options={CASES.map(({value, label}) => ({value, label: t(label)}))}
						value={cases}
						onChange={(value) => onChange({...settings, cases: value})}
					/>
				</>
			)}
			<p className={b('setting-name')}>
				{targetName}
				<small>{t(f2l ? 'trainer.drill.unit_pairs' : flow ? 'trainer.drill.unit_solves' : 'trainer.drill.unit_cases')}</small>
			</p>
			<ChoiceGroup
				className={b('targets')}
				label={targetName}
				// 0 stands for no end.
				options={DRILL_TARGETS.map((n) => ({value: n ?? 0, label: n ?? t('trainer.drill.endless')}))}
				value={target ?? 0}
				onChange={(n) => onChange({...settings, target: DRILL_TARGETS.find((other) => (other ?? 0) === n) ?? null})}
			/>
			{(f2l || !mode) && (
				<>
					<p className={b('setting-name')}>
						{t(mode ? 'trainer.drill.open_slots' : 'trainer.drill.open_slots_f2l')}
						<small>{t('trainer.drill.from_above')}</small>
					</p>
					<div className={b('slots')} role="group" aria-label={t('trainer.drill.open_slots')}>
						{SLOTS.map((slot) => {
							const open = openSlots.includes(slot);
							return (
								<button
									key={slot}
									type="button"
									className={b('slot', {open})}
									aria-pressed={open}
									onClick={() => toggle(slot)}
								>
									{t(`trainer.f2l_slot_${slot}`)}
								</button>
							);
						})}
					</div>
				</>
			)}
		</div>
	);
}
