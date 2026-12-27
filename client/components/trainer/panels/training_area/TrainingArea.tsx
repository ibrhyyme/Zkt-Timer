/**
 * TrainingArea: the study screen under the header. The session strip on top, then the case: its
 * name, the cube, the moves and the time in the middle, its times at the sides (StatsPanel). The
 * same places with a smart cube and without one.
 */
import React, {useState, useEffect, useMemo, useCallback} from 'react';
import {useDispatch} from 'react-redux';
import block from '../../../../styles/bem';
import {useTrainerContext} from '../../TrainerContext';
import {useLLPatternsReady} from '../../../../util/trainer/ll_patterns';
import {isLLCategory, getDefaultFrontFace, getPuzzleType, algToId, expandNotation, computeSetupInverse, getEffectiveOrientation} from '../../../../util/trainer/algorithm_engine';
import {generateLLPattern} from '../../../../util/trainer/pattern_utils';
import {caseScramble} from '../../../../util/trainer/case_scramble';
import {drillCase, drilledFor, type DrilledCase} from '../../../../util/trainer/drilled_case';
import {getAlgNotation} from '../../../../util/trainer/trainer_library';
import {caseTitle} from '../../../../util/trainer/case_rows';
import {fetchDefaultAlgs, getLastTimes, deleteTrainerSolve} from '../../hooks/useAlgorithmData';
import CubeViewer from './CubeViewer';
import SessionStrip from './SessionStrip';
import {StudyIcons} from './StudyTools';
import TrainerTimer from './TrainerTimer';
import TrainerSmartCube from './TrainerSmartCube';
import LearnedButton from './LearnedButton';
import AlternativesPicker from '../stats_panel/AlternativesPicker';
import StatsPanel from '../stats_panel/StatsPanel';
import {useTranslation} from 'react-i18next';
import {CaretDown, CaretUp, X, Plus} from 'phosphor-react';
import {useMe} from '../../../../util/hooks/useMe';
import {useGeneral} from '../../../../util/hooks/useGeneral';
import {openAddToSet} from '../../sets/AddToSetSheet';
import {toAddItems} from '../../sets/add_items';
import {useWakeLock} from '../../../../util/hooks/useWakeLock';
import {distinctCategoryCount, smartSkipSummary} from '../../../../util/trainer/set_queue';
import {followsSmartCube} from '../../../../util/trainer/study_mode';
import {DEFAULT_TRAINER_OPTIONS} from '../../../../util/trainer/trainer_options_sync';
import './SetStudy.scss';
import './Study.scss';

const b = block('trainer');

/** Parts of the middle where a tap on a phone is not a tap for the timer (the timer takes its own). */
const AREA_CONTROLS = ['timer', 'training-alg-bar', 'study-icons', 'smart-camera-pad'];

/** Sets whose Smart Cube filter notice was closed in this app session (trainer-sets 6.5). */
const smartSkipDismissed = new Set<string>();

export default function TrainingArea() {
	const {t} = useTranslation();
	const me = useMe();
	const {state, dispatch} = useTrainerContext();
	const reduxDispatch = useDispatch();
	const modals = useGeneral('modals');
	// The add-to-set sheet (or any modal) owns the keyboard while it is open.
	const modalOpen = Array.isArray(modals) && modals.length > 0;
	useLLPatternsReady();
	const {currentAlgorithm, options} = state;

	// Wake lock — timer aktifken ekran sonmesin (smart mode kendi wake lock'unu yonetir)
	useWakeLock(options.wakeLockEnabled && state.timerState === 'RUNNING');

	const hasMultipleAlgorithms = state.checkedAlgorithms.length > 1;

	const [setupAlg, setSetupAlg] = useState<string | null>(null);
	// The moves drilled for the case on the screen, random AUF included. Drawn here once, for every
	// part that shows or follows them (picture, scramble, smart cube).
	const [drawnCase, setDrawnCase] = useState<DrilledCase | null>(null);
	const drilled = drilledFor(drawnCase, currentAlgorithm);
	const withAUF = options.randomizeAUF ? drilled : null;
	// 2D pattern of the drilled algorithm; the pattern files know it only without an AUF.
	const [aufPattern, setAufPattern] = useState<{drilled: DrilledCase; pattern: string | null} | null>(null);
	const [showAlts, setShowAlts] = useState(false);

	// A new draw for every case that comes up, the same one again included (each ADVANCE makes a new
	// currentAlgorithm). Its own effect: the smart cube follows it at once, without waiting for the
	// scramble or the pattern below.
	useEffect(() => {
		if (!currentAlgorithm || getPuzzleType(currentAlgorithm.category) !== '3x3x3') return undefined;
		let cancelled = false;
		drillCase(currentAlgorithm, options.randomizeAUF).then((drawn) => {
			if (!cancelled) setDrawnCase(drawn);
		});
		return () => {
			cancelled = true;
		};
	}, [currentAlgorithm, options.randomizeAUF]);

	// Setup algoritmasi
	useEffect(() => {
		if (!currentAlgorithm) {
			setSetupAlg(null);
			return;
		}

		let cancelled = false;
		const is3x3 = getPuzzleType(currentAlgorithm.category) === '3x3x3';
		// AUF sadece 3x3 kategorilerinde anlamli (U-yuzu ayari)
		const useAUF = options.randomizeAUF && is3x3;

		const run = async () => {
			if (useAUF) {
				if (!withAUF) return;
				const effAlg = withAUF.moves.join(' ');
				// A solver's scramble, not the algorithm backwards (case_scramble.ts).
				const scramble = await caseScramble(effAlg);
				const setup = scramble !== null ? scramble : await computeSetupInverse(effAlg);
				if (cancelled) return;
				setSetupAlg(setup || null);
				// LL kategorilerde AUF'lu alg pattern JSON'unda bulunmaz — runtime uret ki 2D korunsun
				const pattern = isLLCategory(currentAlgorithm.category)
					? await generateLLPattern(effAlg)
					: null;
				if (cancelled) return;
				setAufPattern({drilled: withAUF, pattern});
				return;
			}

			if (is3x3) {
				const scramble = await caseScramble(currentAlgorithm.algorithm);
				if (cancelled) return;
				if (scramble !== null) {
					setSetupAlg(scramble || null);
					return;
				}
			}

			// Other puzzles (and a 3x3 algorithm the solver could not take): primary → entry.setup,
			// alternative → runtime inverse
			const defaults = await fetchDefaultAlgs();
			if (cancelled) return;
			const subsets = defaults[currentAlgorithm.category];
			if (!subsets) {
				setSetupAlg(null);
				return;
			}
			for (const sub of subsets) {
				const entry = sub.algorithms.find((a: any) => a.name === currentAlgorithm.name);
				if (entry) {
					// Primary algoritma ise pre-computed Kociemba-optimized setup kullan
					if (expandNotation(entry.algorithm) === expandNotation(currentAlgorithm.algorithm)) {
						if (!cancelled) setSetupAlg(entry.setup || null);
						return;
					}
					// FTO: every library alternative solves the case of the main algorithm (data/fto
					// build checks it), so the case's scramble serves; its inverse would give it away.
					if (getPuzzleType(currentAlgorithm.category) === 'fto' && entry.setup) {
						if (!cancelled) setSetupAlg(entry.setup);
						return;
					}
					// Alternatif secilmisse runtime'da inverse hesapla
					const inverse = await computeSetupInverse(currentAlgorithm.algorithm, currentAlgorithm.category);
					if (!cancelled) setSetupAlg(inverse);
					return;
				}
			}
			if (!cancelled) setSetupAlg(null);
		};

		run();
		return () => { cancelled = true; };
	}, [currentAlgorithm, options.randomizeAUF, withAUF]);

	// Algoritma degistiginde alternatifleri kapat
	useEffect(() => {
		setShowAlts(false);
	}, [currentAlgorithm?.algorithm]);

	// Timer calisirken alternatifleri kapat
	useEffect(() => {
		if (state.timerState === 'RUNNING') setShowAlts(false);
	}, [state.timerState]);

	// Disariya tiklaninca alternatifleri kapat
	useEffect(() => {
		if (!showAlts) return;
		const handleClose = () => setShowAlts(false);
		document.addEventListener('click', handleClose);
		return () => document.removeEventListener('click', handleClose);
	}, [showAlts]);

	// On a phone a tap anywhere around the cube starts or stops the timer.
	const handleAreaTouch = useCallback((e: React.MouseEvent) => {
		// The tap that closes the list of alternatives does nothing else.
		if (window.innerWidth > 768 || showAlts) return;
		const target = e.target as HTMLElement;
		if (AREA_CONTROLS.some((name) => target.closest(`.${b(name)}`))) return;
		document.querySelector<HTMLElement>('.zt-trainer__timer')?.click();
	}, [showAlts]);

	// Sol/sag ok + Backspace klavye kisayollari
	useEffect(() => {
		const handleKeyDown = (e: KeyboardEvent) => {
			if (state.timerState === 'RUNNING' || modalOpen) return;

			if (hasMultipleAlgorithms && e.code === 'ArrowLeft') {
				e.preventDefault();
				dispatch({type: 'PREVIOUS_ALGORITHM'});
			} else if (hasMultipleAlgorithms && e.code === 'ArrowRight') {
				e.preventDefault();
				dispatch({type: 'ADVANCE_ALGORITHM'});
			} else if (e.code === 'Backspace' && currentAlgorithm) {
				e.preventDefault();
				const algId = algToId(currentAlgorithm.algorithm);
				const records = getLastTimes(algId);
				if (records.length > 0) {
					deleteTrainerSolve(algId, records.length - 1);
				}
			}
		};

		window.addEventListener('keydown', handleKeyDown);
		return () => window.removeEventListener('keydown', handleKeyDown);
	}, [hasMultipleAlgorithms, state.timerState, dispatch, currentAlgorithm, modalOpen]);

	// "Add to set" mid-drill: the case on screen goes in with the algorithm being drilled (an
	// alternative if one was picked; the random AUF is not part of it), and training goes on.
	const handleAddToSet = useCallback(
		(e: React.MouseEvent<HTMLButtonElement>) => {
			e.stopPropagation();
			// Space on a focused button would press it again once the sheet closes.
			e.currentTarget.blur();
			if (!currentAlgorithm) return;
			const {category, name, algorithm} = currentAlgorithm;
			openAddToSet(reduxDispatch, t, toAddItems([{category, name, algorithm}]));
		},
		[currentAlgorithm, reduxDispatch, t]
	);

	// ── Set study (trainer-sets 6.1, 6.4, 6.5) ──
	const activeSet = state.activeSet;
	const setItems = activeSet?.items;
	// Smart Cube mode runs only the 3x3 rows of a set; the rest wait for Standard (filterForMode).
	const smartSkip = useMemo(
		() => (setItems && state.mode === 'smart' ? smartSkipSummary(setItems) : null),
		[setItems, state.mode]
	);
	// A category tag above the case name only when the set mixes categories.
	const mixedCategories = useMemo(() => (setItems ? distinctCategoryCount(setItems) > 1 : false), [setItems]);
	const [skipNoticeHidden, setSkipNoticeHidden] = useState(() => !!activeSet && smartSkipDismissed.has(activeSet.id));
	useEffect(() => {
		setSkipNoticeHidden(!!activeSet && smartSkipDismissed.has(activeSet.id));
	}, [activeSet?.id]);
	const dismissSkipNotice = useCallback(
		(e: React.MouseEvent) => {
			e.stopPropagation();
			if (activeSet) smartSkipDismissed.add(activeSet.id);
			setSkipNoticeHidden(true);
		},
		[activeSet]
	);
	const studyStandard = useCallback(() => {
		dispatch({type: 'SET_STUDY_MODE', payload: 'standard'});
	}, [dispatch]);

	// Cold /trainer/algorithms/train?set=<code>: the set is still loading (useTrainerUrlSync).
	if (state.pendingSetCode && !activeSet) {
		return (
			<div className={b('training-area')}>
				<div className={b('set-state')} role="status">
					<div className={b('set-state-spinner')} aria-hidden="true" />
					<p className={b('set-state-title')}>{t('trainer.sets.loading')}</p>
				</div>
			</div>
		);
	}

	// Smart Cube mode on a set with no 3x3 row: nothing to run here, offer Standard.
	if (activeSet && smartSkip && smartSkip.count > 0 && smartSkip.count === activeSet.items.length) {
		return (
			<div className={b('training-area')}>
				<div className={b('set-state')}>
					<p className={b('set-state-title')}>{t('trainer.sets.smart_none')}</p>
					<button type="button" className={b('set-state-btn')} onClick={studyStandard}>
						{t('trainer.sets.study_standard')}
					</button>
				</div>
			</div>
		);
	}

	if (!currentAlgorithm) {
		return (
			<div className={b('training-area')}>
				<div className={b('training-empty')}>
					<p>{t('trainer.select_algorithms_hint')}</p>
				</div>
			</div>
		);
	}

	const showSkipNotice = !!smartSkip && smartSkip.count > 0 && !skipNoticeHidden;
	const categoryTag =
		mixedCategories && options.showCaseName ? (
			<span className={b('set-category-tag')}>{currentAlgorithm.category}</span>
		) : null;
	const running = state.timerState === 'RUNNING';
	const caseName = caseTitle(currentAlgorithm.name, t);

	const useSmartCube = followsSmartCube(state);

	// Etkin top/front face — whiteOnBottom aktifse D/F preset'i uygulanir
	const effectiveOrientation = getEffectiveOrientation({
		topFace: options.topFace,
		frontFace: options.frontFace,
		whiteOnBottom: options.whiteOnBottom,
	});
	const cubeViewerTopFace = effectiveOrientation.topFace;
	const cubeViewerFrontFace = isLLCategory(currentAlgorithm.category)
		? getDefaultFrontFace(cubeViewerTopFace)
		: effectiveOrientation.frontFace;

	// Random AUF acikken gosterilecek alg + LL pattern override: ikisi birlikte degisir. The same case
	// again keeps the last draw on the screen until the new one is ready.
	const shown = aufPattern?.drilled;
	const aufActive =
		options.randomizeAUF &&
		shown?.card.algorithm === currentAlgorithm.algorithm &&
		shown.card.category === currentAlgorithm.category;
	const displayAlg = aufActive ? shown.moves.join(' ') : currentAlgorithm.algorithm;
	// The source's own spelling (FTO: Wegner's notation), only for the library text as it is.
	const writtenAlg = aufActive ? null : getAlgNotation(currentAlgorithm.category, currentAlgorithm.algorithm);
	const llPatternOverride = aufActive ? aufPattern.pattern : null;

	return (
		<div className={b('training-area')}>
			<SessionStrip topFace={cubeViewerTopFace} frontFace={cubeViewerFrontFace} />

			{/* Set in Smart Cube mode: which rows wait for Standard (dismissable, once per session) */}
			{showSkipNotice && (
				<div className={b('set-notice')} role="note">
					<span>
						{t('trainer.sets.smart_skipped', {
							count: smartSkip!.count,
							puzzles: smartSkip!.cubeTypes.join(', '),
						})}
					</span>
					<button
						type="button"
						className={b('set-notice-close')}
						onClick={dismissSkipNotice}
						aria-label={t('trainer.sets.dismiss')}
						title={t('trainer.sets.dismiss')}
					>
						<X size={16} weight="bold" />
					</button>
				</div>
			)}

			<div
				className={b('study-columns')}
				style={{'--study-cube-scale': options.cubeSize / DEFAULT_TRAINER_OPTIONS.cubeSize} as React.CSSProperties}
			>
				<div className={b('training-main')} onClick={handleAreaTouch}>
					{/* Case name with its alternatives, the learning mark and "Add to set" beside it */}
					<div className={b('training-alg-bar')}>
						{options.showCaseName && (
							<div className={b('case-name')}>
								{categoryTag}
								<button
									type="button"
									className={b('case-name-btn', {long: caseName.length > 12})}
									onClick={(e) => {
										// Not for the listener that closes the list on a click elsewhere.
										e.stopPropagation();
										setShowAlts((v) => !v);
									}}
									disabled={running}
									aria-expanded={showAlts}
								>
									<span>{caseName}</span>
									{showAlts ? <CaretUp size={14} weight="bold" /> : <CaretDown size={14} weight="bold" />}
								</button>
								{showAlts && (
									<div className={b('case-alts')} onClick={(e) => e.stopPropagation()}>
										<AlternativesPicker />
									</div>
								)}
							</div>
						)}
						<LearnedButton algorithm={currentAlgorithm.algorithm} disabled={running} />
						{me && (
							<button
								type="button"
								className={b('study-btn', {small: true})}
								onClick={handleAddToSet}
								disabled={running}
								aria-label={t('trainer.sets.add_to.button')}
								title={t('trainer.sets.add_to.button')}
							>
								<Plus size={13} weight="bold" aria-hidden="true" />
								<span className={b('add-to-set-text')}>{t('trainer.sets.add_to.button')}</span>
							</button>
						)}
					</div>

					{useSmartCube ? (
						<TrainerSmartCube drilled={drilled} />
					) : (
						<>
							{setupAlg && (
								<div className={b('training-setup')}>
									<span>{t('trainer.scramble_label')}:</span> <code>{setupAlg}</code>
								</div>
							)}
							<div className={b('training-cube')}>
								<CubeViewer
									algorithm={displayAlg}
									category={currentAlgorithm.category}
									topFace={cubeViewerTopFace}
									frontFace={cubeViewerFrontFace}
									backView={options.backView}
									llPatternOverride={llPatternOverride}
								/>
							</div>
							{/* Hidden moves keep their place. */}
							<div className={b('training-main-alg', {hidden: state.isMoveMasked})}>
								<code>{displayAlg}</code>
								{writtenAlg && (
									<div className={b('training-notation')}>
										<span>{t('trainer.notation_label')}</span> <code>{writtenAlg}</code>
									</div>
								)}
							</div>
							<div className={b('study-line', {keyboard: true})}>
								{state.timerState === 'IDLE' && <span className={b('timer-hint')}>Space</span>}
							</div>
						</>
					)}

					<TrainerTimer />
					<StudyIcons />
				</div>

				<StatsPanel />
			</div>
		</div>
	);
}
