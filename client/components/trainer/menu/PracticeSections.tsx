/** The menu's practices that are not about learning one algorithm. A new one is a MenuRow here. */
import React from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import {EFFICIENCY_TYPES} from '../../../util/trainer/efficiency/constants';
import {efficiencyTypePath} from '../efficiency/EfficiencyContext';
import {EFFICIENCY_TYPE_LABEL} from '../efficiency/components/EfficiencyTypePicker';
import {useQuestProgress} from '../recognition/hooks/useQuestProgress';
import CaseThumb from './CaseThumb';
import MenuRow from './MenuRow';
import type {MenuData} from './menu_data';
import './TrainerMenu.scss';

const b = block('trainer-menu');

export function EyeSection({data}: {data: MenuData | null}) {
	const {t} = useTranslation();
	const {stepStatuses, masteredCount} = useQuestProgress();
	const cover = data?.categories.PLL?.cover;

	return (
		<section className={b('section')}>
			<h2 className={b('section-title')}>{t('trainer.menu.eye')}</h2>
			<div className={b('card', {list: true})}>
				<MenuRow
					to="/trainer/recognition"
					picture={cover ? <CaseThumb info={{category: 'PLL', algorithm: cover}} className={b('row-case')} /> : null}
					title={t('trainer.landing_recognition_title')}
					detail={
						masteredCount > 0
							? t('trainer.menu.recognition_progress', {done: masteredCount, total: stepStatuses.length})
							: t('trainer.menu.recognition_desc')
					}
				/>
			</div>
		</section>
	);
}

export function CrossSection() {
	const {t} = useTranslation();
	return (
		<section className={b('section')}>
			<h2 className={b('section-title')}>{t('trainer.efficiency.type_cross')}</h2>
			<div className={b('card', {list: true})}>
				<div className={b('row', {static: true})}>
					<span className={b('row-pic')}>
						{/* The cross pieces alone, two of them out of place. */}
						<CaseThumb info={{category: 'Cross', algorithm: "F R' D2"}} className={b('row-case')} />
					</span>
					<span className={b('row-body')}>
						<span className={b('row-title')}>{t('trainer.landing_efficiency_desc')}</span>
						<span className={b('row-links')}>
							{EFFICIENCY_TYPES.map((type) => (
								<Link key={type} className={b('row-link')} to={efficiencyTypePath(type)}>
									{t(EFFICIENCY_TYPE_LABEL[type])}
								</Link>
							))}
						</span>
					</span>
				</div>
			</div>
		</section>
	);
}
