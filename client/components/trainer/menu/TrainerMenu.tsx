/**
 * TrainerMenu: the trainer's first page (/trainer, also /trainer/modes).
 *
 * On top what the member can go on with (StudyCard), or where to start for someone without a
 * solve on this device. Below it every way to study: algorithms by puzzle and category, sets, and
 * the practices that are not about one algorithm. The study mode picked here goes along.
 */
import React, {useState} from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import {useGeneral} from '../../../util/hooks/useGeneral';
import {useIsMobile} from '../../../util/hooks/useIsMobile';
import {menuStudyMode} from '../../../util/trainer/study_mode';
import {useTrainerContext} from '../TrainerContext';
import StudyModeSwitch from '../hub/StudyModeSwitch';
import CubeConnectButton from '../hub/CubeConnectButton';
import TrainerSettingsButton from '../hub/TrainerSettingsButton';
import {hasSolves, useMenuData} from './menu_data';
import StudyCard, {WeekPart} from './StudyCard';
import StarterCard from './StarterCard';
import LearnSection from './LearnSection';
import SetsSection from './SetsSection';
import EndlessSection from './EndlessSection';
import AttackSection from './AttackSection';
import PageAd from '../../layout/guest_ad/PageAd';
import TrainerGuideButton from './TrainerGuide';
import {CrossSection, EyeSection} from './PracticeSections';
import './TrainerMenu.scss';

const b = block('trainer-menu');

export default function TrainerMenu() {
	const {t} = useTranslation();
	const {state} = useTrainerContext();
	const data = useMenuData();
	const [studied] = useState(hasSolves);
	const phone = useIsMobile();
	// With the mobile shell the page's title bar carries the h1 (Trainer.tsx).
	const mobileMode = useGeneral('mobile_mode');
	const smart = menuStudyMode(state) === 'smart';

	return (
		<div className={b()}>
			<div className={b('page')}>
				<header className={b('head')}>
					{mobileMode ? null : <h1 className={b('title')}>{t('trainer.title')}</h1>}
					<div className={b('controls', {cube: smart})}>
						<StudyModeSwitch block={mobileMode} />
						{smart ? <CubeConnectButton /> : null}
						<TrainerGuideButton />
						<TrainerSettingsButton />
					</div>
				</header>

				{studied ? <StudyCard data={data} week={!phone} /> : <StarterCard data={data} />}

				<div className={b('columns')}>
					{/* What one does to get faster: right column on a computer, over the categories on a phone. */}
					<div className={b('side')}>
						<EndlessSection data={data} />
						<AttackSection data={data} />
					</div>
					<LearnSection data={data} titled />
					<div className={b('side')}>
						<EyeSection data={data} />
						<CrossSection />
					</div>
					<SetsSection />
				</div>

				{studied && phone ? (
					<div className={b('card')}>
						<WeekPart data={data} />
					</div>
				) : null}
				<PageAd />
			</div>
		</div>
	);
}
