/** StarterCard: the menu's top card for someone without a solve on this device: three first categories. */
import React from 'react';
import {useLocation} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import {menuStudyMode} from '../../../util/trainer/study_mode';
import {buildAlgorithmsPath, keepLanguageParam} from '../../../util/trainer/url/trainer_url';
import {categoryToSlug} from '../../../util/trainer/url/category_slug';
import {useTrainerContext} from '../TrainerContext';
import CaseThumb from './CaseThumb';
import type {MenuData} from './menu_data';
import './TrainerMenu.scss';

const b = block('trainer-menu');

const STARTERS = [
	{category: '2-Look OLL', descKey: 'trainer.menu.start_2look_oll'},
	{category: '2-Look PLL', descKey: 'trainer.menu.start_2look_pll'},
	{category: 'F2L', descKey: 'trainer.menu.start_f2l'},
];

export default function StarterCard({data}: {data: MenuData | null}) {
	const {t} = useTranslation();
	const {state} = useTrainerContext();
	const {search} = useLocation();
	const mode = menuStudyMode(state);

	return (
		<section className={b('section')}>
			<h2 className={b('section-title')}>{t('trainer.menu.where_to_start')}</h2>
			<div className={b('card', {starters: true})}>
				{STARTERS.map(({category, descKey}, i) => {
					const card = data?.categories[category];
					return (
						<div key={category} className={b('starter')}>
							<span className={b('starter-pic')}>
								{card ? <CaseThumb info={{category, algorithm: card.cover}} className={b('starter-case')} /> : null}
							</span>
							<div className={b('starter-body')}>
								<h3 className={b('part-title')}>{category}</h3>
								<p className={b('part-note')}>{t(descKey)}</p>
								<div className={b('part-action')}>
									<Button
										primary={i === 0}
										text={t('trainer.menu.open_category', {name: category})}
										to={keepLanguageParam(buildAlgorithmsPath(null, {cat: categoryToSlug(category), mode}), search)}
									/>
								</div>
							</div>
						</div>
					);
				})}
			</div>
		</section>
	);
}
