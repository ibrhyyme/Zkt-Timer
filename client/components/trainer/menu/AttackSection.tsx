/** AttackSection: every PLL or every OLL in one time, with the member's record on this device. */
import React from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import {ATTACK_CATEGORIES, attackPath} from '../drills/drill_modes';
import type {AttackCategory} from '../drills/drill_modes';
import {shortTime} from '../drills/StageTimes';
import CaseThumb from './CaseThumb';
import MenuRow from './MenuRow';
import type {MenuData} from './menu_data';
import './TrainerMenu.scss';

const b = block('trainer-menu');

const CASES: Record<AttackCategory, number> = {PLL: 21, OLL: 57};

export default function AttackSection({data}: {data: MenuData | null}) {
	const {t} = useTranslation();
	return (
		<section className={b('section')}>
			<h2 className={b('section-title')}>{t('trainer.menu.attack')}</h2>
			<div className={b('card', {list: true})}>
				{ATTACK_CATEGORIES.map((category) => {
					const cover = data?.categories[category]?.cover;
					const record = data?.attack[category];
					return (
						<MenuRow
							key={category}
							to={attackPath(category)}
							picture={cover ? <CaseThumb info={{category, algorithm: cover}} className={b('row-case')} /> : null}
							title={t('trainer.attack.title', {category})}
							detail={t('trainer.menu.attack_desc', {n: CASES[category], category})}
							end={record ? {label: t('trainer.menu.your_record'), value: shortTime(record)} : undefined}
						/>
					);
				})}
			</div>
		</section>
	);
}
