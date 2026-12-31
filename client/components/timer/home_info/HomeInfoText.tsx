/**
 * What the timer is and does, for a visitor without an account: the text under the timer
 * (HomeInfo) and the same text in the server body of `/` (PageSummary), so a crawler without
 * JavaScript reads what a visitor can scroll to. Runs in node too: no stylesheet import.
 *
 * The opening (`home_info`) was written for this place. The parts after it reuse lines of the
 * landing page, which were checked against the app there.
 */
import React from 'react';
import {useTranslation} from 'react-i18next';
import {useLocation} from 'react-router-dom';
import {SUPPORTED_LANGUAGES} from '../../../../shared/i18n_language';
import {menuPath} from '../../../../shared/seo_language';
import block from '../../../styles/bem';
import InfoSections, {InfoSection} from '../../common/info_sections/InfoSections';
import {SUPPORTED_SMART_CUBE_BRANDS} from '../smart_cube/bluetooth/supported_cubes';

const b = block('home-info');

function HomeInfoText() {
	const {t, i18n} = useTranslation();
	const {search} = useLocation();

	const vars = {brands: SUPPORTED_SMART_CUBE_BRANDS.length};
	const lines = (...keys: string[]) => keys.map((key) => t(key, vars));
	const link = (path: string, label: string, hash = '') => ({
		to: menuPath(path, search, i18n.language) + hash,
		label: t(label),
	});

	const sections: InfoSection[] = [
		{
			body: [
				...(t('home_info.intro', {returnObjects: true}) as string[]),
				t('welcome_inside.platforms', {languages: SUPPORTED_LANGUAGES.length}),
			],
			list: lines(
				'welcome_chapters.timer.fact_1',
				'welcome_inside.timer.solvers',
				'welcome_inside.timer.layout'
			),
			links: [link('/scramble', 'scramble_page.heading')],
		},
		...(t('home_info.sections', {returnObjects: true}) as InfoSection[]),
		{
			title: t('welcome_chapters.smart.title'),
			body: lines('welcome_chapters.smart.body'),
			list: lines(
				'welcome_chapters.smart.fact_1',
				'welcome_chapters.smart.fact_2',
				'welcome_chapters.smart.fact_3',
				'welcome_inside.smart.scramble'
			),
			links: [link('/help', 'help.title', '#smart-cube')],
		},
		{
			title: t('welcome_chapters.stats.title'),
			body: lines('welcome_chapters.stats.body'),
			list: lines(
				'welcome_chapters.stats.fact_1',
				'welcome_inside.stats.charts',
				'welcome_inside.stats.sessions',
				'welcome_inside.stats.goals',
				'welcome_inside.stats.import'
			),
		},
		{
			title: t('welcome_chapters.trainer.title'),
			list: lines(
				'welcome_chapters.trainer.fact_1',
				'welcome_chapters.trainer.fact_2',
				'welcome_chapters.trainer.fact_3',
				'welcome_inside.training.quest'
			),
			links: [link('/trainer', 'seo.nav_trainer_name')],
		},
		{
			title: t('welcome_chapters.together.title'),
			body: lines('welcome_chapters.together.body'),
			list: lines(
				'welcome_chapters.together.fact_1',
				'welcome_chapters.together.fact_2',
				'welcome_chapters.together.fact_3'
			),
			links: [link('/rooms', 'seo.nav_rooms_name'), link('/battle', 'seo.nav_battle_name')],
		},
		{
			title: t('welcome_chapters.hands.title'),
			body: lines('welcome_chapters.hands.body'),
			list: lines(
				'welcome_chapters.hands.requires',
				'welcome_chapters.hands.fact_2',
				'welcome_chapters.hands.fact_3'
			),
			links: [link('/pro', 'seo.nav_pro_name')],
		},
		{
			title: t('welcome_wca.title'),
			list: lines(
				'welcome_wca.feat_live_desc',
				'welcome_wca.feat_assignments_desc',
				'welcome_wca.feat_records_desc',
				'welcome_inside.competitions.upcoming',
				'welcome_inside.competitions.records'
			),
			links: [link('/competitions', 'seo.nav_competitions_name')],
		},
	];

	return (
		<>
			<h2 className={b('title')}>{t('home_info.heading')}</h2>
			<InfoSections sections={sections} heading="h3" />
		</>
	);
}

// The timer page re-renders on every solve; this text only changes with the language.
export default React.memo(HomeInfoText);
