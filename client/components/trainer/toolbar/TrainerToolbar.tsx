import React from 'react';
import type {ReactNode} from 'react';
import block from '../../../styles/bem';
import {useTrainerContext} from '../TrainerContext';
import {getPuzzleType} from '../../../util/trainer/algorithm_engine';
import {shownStudyMode} from '../../../util/trainer/study_mode';
import {useTranslation} from 'react-i18next';
import TrainerModeHeader from '../common/TrainerModeHeader';
import type {TrainerCrumb} from '../common/TrainerModeHeader';
import HeaderStudySwitch from '../hub/HeaderStudySwitch';
import CubeConnectButton from '../hub/CubeConnectButton';
import TrainerSettingsButton from '../hub/TrainerSettingsButton';
import '../panels/training_area/SetStudy.scss';
import {useHistory, useLocation} from 'react-router-dom';
import {buildSetPath, parseSetPath} from '../../../util/trainer/url/trainer_url';
import {cubeTypeOfCategory} from '../../../../shared/trainer/alg_sets';
import {peekCachedAlgSet} from '../../../lib/alg_sets/loader';
import {useMySets} from '../../../lib/alg_sets/store';
import {useMe} from '../../../util/hooks/useMe';
import {useIsMobile} from '../../../util/hooks/useIsMobile';
import {readAlgSetCache} from '../../../lib/alg_sets/cache';
import type {MyAlgSetsData} from '../../../lib/alg_sets/types';

const bh = block('trainer-header');

/** Name of an own or saved set by its code, from a My Sets list. */
function listedSetName(list: MyAlgSetsData | null | undefined, code: string): string | null {
	if (!list) return null;
	const own = list.own.find((set) => set.code === code);
	if (own) return own.name;
	return list.saved.find((entry) => entry.set?.code === code)?.set?.name || null;
}

interface Props {
	/** Buttons of the page itself, before the trainer's own. */
	extra?: ReactNode;
	/** Name of the set on the page; one the member neither owns nor saved is not kept on the device. */
	openSetName?: string;
	/** One step up inside the page (the set picker on a phone), instead of leaving it. */
	onStepBack?: () => void;
}

export default function TrainerToolbar({extra, openSetName, onStepBack}: Props) {
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();
	const smartMode = shownStudyMode(state) === 'smart';
	const history = useHistory();
	const location = useLocation();
	// My Sets list (re-renders when it changes), for the set crumbs.
	const mySets = useMySets();
	const me = useMe();
	const phone = useIsMobile();

	const activeCategory = state.currentAlgorithm?.category || state.selectedCategory || '';
	const is3x3Category = activeCategory !== '' && getPuzzleType(activeCategory) === '3x3x3';

	// TrainerToolbar is drawn for the Algorithm Trainer and the Algorithm Sets pages only (TrainerContent).
	if (state.mode !== 'standard' && state.mode !== 'smart') return null;

	const view = state.view;
	// A set study (or a set link still loading) belongs to the set: back goes to its page
	// (trainer-sets 6.1). Leaving the training view clears activeSet in the reducer.
	const studySetCode = view === 'training' ? state.activeSet?.code || state.pendingSetCode : null;
	const routeSet = view === 'set' || view === 'set-add' ? parseSetPath(location.pathname) : null;
	const setCode = studySetCode || routeSet?.code || null;
	// Own and saved sets live in My Sets; any other set was opened from Community Sets or a shared
	// link. Known from the My Sets list (in memory, else the device copy, no request) or the set's
	// own device copy.
	const myListName = setCode
		? listedSetName(mySets.data, setCode) ||
		  (mySets.data ? null : listedSetName(readAlgSetCache(me?.id).list, setCode))
		: null;
	const mine = !!myListName || (!!setCode && !!peekCachedAlgSet(setCode));
	const knownSetName =
		(studySetCode ? state.activeSet?.name : null) || myListName || (setCode ? peekCachedAlgSet(setCode)?.name : null) || null;
	const setName = knownSetName || openSetName || t('trainer.hub.set_crumb');

	const toHub = () => dispatch({type: 'SET_VIEW', payload: 'landing'});
	const toCatalog = () => dispatch({type: 'SET_VIEW', payload: 'catalog'});
	const toSelection = () => dispatch({type: 'SET_VIEW', payload: 'selection'});
	const toMySets = () => dispatch({type: 'SET_VIEW', payload: 'sets'});
	const toCommunity = () => dispatch({type: 'SET_VIEW', payload: 'community'});
	const toSetPage = () => {
		if (setCode) history.push(buildSetPath({code: setCode, name: knownSetName}));
	};

	const menuCrumb = {label: t('trainer.title'), onClick: toHub};
	const mySetsCrumb = {label: t('trainer.sets.my_sets'), onClick: toMySets};
	const communityCrumb = {label: t('trainer.hub.community_title'), onClick: toCommunity};
	/** "Trainer / 3x3 / OLL": the puzzle leads to its category list. */
	const categoryTrail = (category: string): TrainerCrumb[] =>
		category
			? [menuCrumb, {label: cubeTypeOfCategory(category), onClick: toCatalog}, {label: category}]
			: [menuCrumb];

	let trail: TrainerCrumb[];
	let onBack: () => void;
	switch (view) {
		case 'sets':
			trail = [menuCrumb, mySetsCrumb];
			onBack = toHub;
			break;
		case 'community':
			trail = [menuCrumb, communityCrumb];
			onBack = toHub;
			break;
		case 'set':
			trail = [menuCrumb, mine ? mySetsCrumb : communityCrumb, {label: setName}];
			onBack = mine ? toMySets : toCommunity;
			break;
		case 'set-add':
			trail = [menuCrumb, mySetsCrumb, {label: setName, onClick: toSetPage}, {label: t('trainer.sets.add_algorithms')}];
			onBack = routeSet ? toSetPage : toMySets;
			break;
		case 'training':
			if (studySetCode) {
				trail = [menuCrumb, mine ? mySetsCrumb : communityCrumb, {label: setName}];
				onBack = toSetPage;
			} else if (state.selectedCategory) {
				trail = categoryTrail(state.selectedCategory);
				onBack = toSelection;
			} else {
				// Cases of several categories, started on the menu.
				trail = [menuCrumb, {label: t('trainer.menu.slowest')}];
				onBack = toHub;
			}
			break;
		case 'selection':
			trail = categoryTrail(state.selectedCategory);
			onBack = toHub;
			break;
		default:
			// The category list.
			trail = [menuCrumb, {label: t('trainer.menu.learn')}];
			onBack = toHub;
	}

	// A phone names the page in its title right above; there the bar says where back goes. The
	// title of the picker's later steps is a category, of Community Sets the site's own word.
	const titled = view === 'selection' || view === 'sets' || view === 'set' || (view === 'set-add' && !onStepBack);
	if (phone && titled && trail.length > 1) trail.pop();

	const actions = (
		<>
			{extra}
			{/* The category list in Smart Cube mode holds 3x3 categories only: the cube can be connected there too. */}
			{smartMode && (is3x3Category || view === 'catalog') ? <CubeConnectButton /> : null}

			{/* Trainer settings belong to studying; the set lists have nothing to set. */}
			{view !== 'sets' && view !== 'community' ? <TrainerSettingsButton /> : null}
		</>
	);

	return (
		<TrainerModeHeader
			trail={trail}
			onBack={onStepBack ?? onBack}
			center={<HeaderStudySwitch />}
			actions={actions}
		/>
	);
}
