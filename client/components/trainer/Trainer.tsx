import React, {useEffect} from 'react';
import './Trainer.scss';
import PageTitle from '../common/page_title/PageTitle';
import block from '../../styles/bem';
import {TrainerProvider, useTrainerContext} from './TrainerContext';
import {useTrainerUrlSync} from './hooks/useTrainerUrlSync';
import AlgorithmSelector from './panels/algorithm_selector/AlgorithmSelector';
import TrainingArea from './panels/training_area/TrainingArea';
import TrainerToolbar from './toolbar/TrainerToolbar';
import TrainerMenu from './menu/TrainerMenu';
import CategoryList from './menu/CategoryList';
import AccountRequired from '../common/account_required/AccountRequired';
import {useMe} from '../../util/hooks/useMe';
import RecognitionRoot from './recognition/RecognitionRoot';
import EfficiencyRoot from './efficiency/EfficiencyRoot';
import CspTraceRoot from './csp_trace/CspTraceRoot';
import {ensureCubingReady} from '../../util/trainer/algorithm_engine';
import {ensureKPuzzleReady} from '../../util/trainer/pattern_utils';
import {loadLLPatterns} from '../../util/trainer/ll_patterns';
import {loadPuzzlePatterns} from '../../util/trainer/puzzle_patterns';
import {loadIsometricPatterns} from '../../util/trainer/isometric_patterns';
import FeatureGuard from '../common/page_disabled/FeatureGuard';
import {useGeneral} from '../../util/hooks/useGeneral';
import StudyModeSwitch from './hub/StudyModeSwitch';
import {accountRequiredKey, isPublicTrainerView, studySwitchPlacement} from './hub/hub_rules';
import {MySets, CommunitySets, AlgSetPage, SetPicker, CommunityBanner} from './sets';
import './common/TrainerAccents.scss';
import './hub/TrainerHub.scss';

const b = block('trainer');
const bh = block('trainer-hub');

function TrainerContent() {
	const {state} = useTrainerContext();
	const me = useMe();
	const mobileMode = useGeneral('mobile_mode');

	// URL ↔ reducer synchronization (mode + standard/smart view). Replaces old manual pushState/popstate
	// hack; back/forward, deep-link, refresh and mobile swipe-back now work correctly.
	useTrainerUrlSync();

	if (state.view === 'landing' || state.view === 'modes') {
		return <TrainerMenu />;
	}

	// Square-1 CSP trace saves nothing, so visitors use it too (owner decision 2026-12-03).
	if (state.mode === 'csp-trace') {
		return <CspTraceRoot />;
	}

	const otherTrainer = state.mode === 'recognition' || state.mode === 'efficiency';

	// The menu, the category list and the category pages stay open to
	// everyone (an SEO surface), but a training session records attempts against an account, so
	// this is where the line is. The Community Sets list and a shared set's page stay open too
	// (trainer-sets 2.4, hub_rules.isPublicTrainerView); the rest says what it needs inside the
	// shell, and My Sets keeps its Community Sets entry for visitors.
	if (!me && otherTrainer) {
		return <AccountRequired descriptionKey="account_required.trainer" />;
	}

	// Recognition mode manages all its own views
	if (state.mode === 'recognition') {
		return <RecognitionRoot />;
	}

	// Efficiency mode (cross/xcross/eocross) manages its own views
	if (state.mode === 'efficiency') {
		return <EfficiencyRoot />;
	}

	// ── Algorithm Trainer (Standard / Smart Cube) ──
	const locked = !me && !isPublicTrainerView(state.view);
	const accountRequired = <AccountRequired descriptionKey={accountRequiredKey(state.view)} />;

	if (state.view === 'training') {
		if (locked) {
			return (
				<>
					<TrainerToolbar />
					<div className={bh('scroll')}>{accountRequired}</div>
				</>
			);
		}
		return (
			<div className={b('study')}>
				<TrainerToolbar />
				<TrainingArea />
			</div>
		);
	}

	// Algorithm Sets: My Sets (with the Community Sets entry on top, visitors included) and
	// Community Sets. Each scrolls in its own container (the page body is locked below).
	if (state.view === 'sets') {
		return (
			<div className={bh('sheet')}>
				<TrainerToolbar />
				<div className={bh('scroll')}>
					<CommunityBanner />
					{locked ? accountRequired : <MySets />}
				</div>
			</div>
		);
	}

	if (state.view === 'community') {
		return (
			<div className={bh('sheet')}>
				<TrainerToolbar />
				<div className={bh('scroll')}>
					<CommunitySets />
				</div>
			</div>
		);
	}

	// A set's page (open to visitors, read only) and its algorithm picker (owner only; the
	// picker owns its layout and scrolling, it has a selection bar at the bottom).
	if (state.view === 'set') {
		return (
			<div className={bh('sheet')}>
				<TrainerToolbar />
				<div className={bh('scroll')}>
					<AlgSetPage />
				</div>
			</div>
		);
	}

	if (state.view === 'set-add') {
		return (
			<div className={bh('sheet')}>
				<TrainerToolbar />
				{locked ? <div className={bh('scroll')}>{accountRequired}</div> : <div className={bh('pane')}><SetPicker /></div>}
			</div>
		);
	}

	// One category's page. Keyed: categories link to each other, and each opens at its top.
	if (state.view === 'selection') return <AlgorithmSelector key={state.selectedCategory} />;

	// The category list.
	const switchRow = !locked && studySwitchPlacement(state.view, mobileMode) === 'row';
	return (
		<div className={bh('sheet')}>
			<TrainerToolbar />
			{switchRow ? (
				<div className={bh('switch-row')}>
					<StudyModeSwitch block />
				</div>
			) : null}
			{locked ? (
				<div className={bh('scroll')}>{accountRequired}</div>
			) : (
				<div className={b('selection-layout')}>
					<CategoryList />
				</div>
			)}
		</div>
	);
}

/**
 * The bar on a phone. A category page has its own h1 (AlgorithmSelector), so the bar only names it.
 * While studying it names the set or the category, which the header has no room for there.
 */
function TrainerTitle() {
	const {state} = useTrainerContext();
	if (state.view === 'training') {
		const studied = state.activeSet?.name || state.currentAlgorithm?.category || state.selectedCategory;
		return <PageTitle pageName={studied || 'Trainer'} />;
	}
	const category = state.view === 'selection' ? state.selectedCategory : '';
	return <PageTitle pageName={category || 'Trainer'} heading={!category} />;
}

export default function Trainer() {
	useEffect(() => {
		ensureCubingReady();
		ensureKPuzzleReady();
		// Warm-up only: the pattern hooks load again (and retry) when they need the data.
		loadLLPatterns().catch(() => {});
		loadPuzzlePatterns().catch(() => {});
		loadIsometricPatterns().catch(() => {});
	}, []);

	useEffect(() => {
		document.documentElement.style.overflow = 'hidden';
		document.body.style.overflow = 'hidden';
		document.documentElement.style.touchAction = 'pan-y';
		document.body.style.touchAction = 'pan-y';
		(document.documentElement.style as any).overscrollBehavior = 'none';
		(document.body.style as any).overscrollBehavior = 'none';
		return () => {
			document.documentElement.style.overflow = '';
			document.body.style.overflow = '';
			document.documentElement.style.touchAction = '';
			document.body.style.touchAction = '';
			(document.documentElement.style as any).overscrollBehavior = '';
			(document.body.style as any).overscrollBehavior = '';
		};
	}, []);

	return (
		<FeatureGuard feature="trainer_enabled" pageNameKey="nav.trainer">
		<TrainerProvider>
			<div className={b()}>
				<TrainerTitle />
				<TrainerContent />
			</div>
		</TrainerProvider>
		</FeatureGuard>
	);
}
