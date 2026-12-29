/**
 * The endless practice of an algorithm set, /trainer/endless-set?set=<code>. It reads the set as studying it
 * does (device copy when offline), and a set that cannot be opened, or that has nothing a smart cube can
 * follow, leads to its page, which says why.
 */
import React, {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useHistory, useLocation} from 'react-router-dom';
import block from '../../../styles/bem';
import PageTitle from '../../common/page_title/PageTitle';
import {loadSetForStudy, peekCachedAlgSet} from '../../../lib/alg_sets/loader';
import {readSetSelection} from '../../../lib/alg_sets/selection';
import type {StudySet} from '../../../lib/alg_sets/types';
import {endlessSetCards} from '../../../util/trainer/drills/create_drill';
import {
	COMMUNITY_PATH,
	MY_SETS_PATH,
	buildSetPath,
	parseTrainerPath,
	parseTrainerSearch,
} from '../../../util/trainer/url/trainer_url';
import CasesScreen from './CasesScreen';
import {ENDLESS_SET, endlessSetPath} from './drill_modes';
import type {DrillChoices} from './drill_settings';
import '../panels/training_area/SetStudy.scss';

const bt = block('trainer');

interface Props {
	settings: DrillChoices;
	onSettings: (settings: DrillChoices) => void;
}

export default function SetEndless({settings, onSettings}: Props) {
	const {t} = useTranslation();
	const history = useHistory();
	const {pathname, search} = useLocation();
	const code = parseTrainerSearch(search).set;
	// On the way out the address is another page's already, and says nothing about the set here.
	const leaving = parseTrainerPath(pathname).mode !== ENDLESS_SET;
	const [loaded, setLoaded] = useState<StudySet | null>(null);
	const set = leaving || loaded?.code === code ? loaded : null;

	useEffect(() => {
		if (leaving) return undefined;
		if (!code) {
			history.replace(MY_SETS_PATH);
			return undefined;
		}
		if (set) return undefined;
		let alive = true;
		const open = (read: StudySet | null) => {
			if (!alive) return;
			if (!read || endlessSetCards(read, readSetSelection(read.id)).length === 0) {
				history.replace(buildSetPath({code}));
				return;
			}
			setLoaded(read);
			// The owner reset the link: the set has a new code.
			if (read.code !== code) history.replace(endlessSetPath(read.code));
		};
		loadSetForStudy(code).then(open, () => open(null));
		return () => {
			alive = false;
		};
	}, [leaving, code, set, history]);

	if (!set) {
		return (
			<>
				<PageTitle pageName={t('trainer.menu.endless')} />
				<div className={bt('training-area')}>
					<div className={bt('set-state')} role="status">
						<div className={bt('set-state-spinner')} aria-hidden="true" />
						<p className={bt('set-state-title')}>{t('trainer.sets.loading')}</p>
					</div>
				</div>
			</>
		);
	}

	// Own and saved sets are kept on the device, any other one came from Community Sets or a link.
	const list = peekCachedAlgSet(set.code)
		? {label: t('trainer.sets.my_sets'), onClick: () => history.push(MY_SETS_PATH)}
		: {label: t('trainer.hub.community_title'), onClick: () => history.push(COMMUNITY_PATH)};

	return (
		<>
			<PageTitle pageName={set.name} />
			<CasesScreen
				key={set.code}
				mode={ENDLESS_SET}
				set={set}
				above={[list, {label: set.name, onClick: () => history.push(buildSetPath(set))}]}
				settings={settings}
				onSettings={onSettings}
			/>
		</>
	);
}
