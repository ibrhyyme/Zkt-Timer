/**
 * An endless practice of one category, or of an algorithm set: its cases come one after the other at random,
 * and none is put on the cube in the hand first. The case is followed by the study screen's cube, so its time goes to the
 * case's own times too.
 */
import React, {useEffect, useMemo, useReducer, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import {onVisibilityChange} from '../../../util/app-visibility';
import {useGeneral} from '../../../util/hooks/useGeneral';
import {caseTitle} from '../../../util/trainer/case_rows';
import {useIsometricPatternsReady} from '../../../util/trainer/isometric_patterns';
import {useLLPatternsReady} from '../../../util/trainer/ll_patterns';
import {casesClocks, casesRound, newCasesRound} from '../../../util/trainer/drills/cases_round';
import {endlessCards, endlessSetCards} from '../../../util/trainer/drills/create_drill';
import {casesSummary} from '../../../util/trainer/drills/summary';
import {shownCubeView} from '../../../util/trainer/cube_view';
import {readSetSelection} from '../../../lib/alg_sets/selection';
import type {StudySet} from '../../../lib/alg_sets/types';
import type {TrainerCrumb} from '../common/TrainerModeHeader';
import {ToolIcons, useMaskTool} from '../panels/training_area/StudyTools';
import TrainerSmartCube from '../panels/training_area/TrainerSmartCube';
import {useDrilledCase} from '../panels/training_area/useDrilledCase';
import {useTrainerContext} from '../TrainerContext';
import type {EndlessMode} from '../types';
import {endlessCategory} from './drill_modes';
import type {DrillChoices} from './drill_settings';
import DrillFrame from './DrillFrame';
import type {DrillStage} from './DrillFrame';
import {DrillSummary, RecentTimes, useCubeTools} from './DrillPanels';
import DrillStrip, {StripPicture, StripTime} from './DrillStrip';
import {DrillTimer, StageRow, StageTimes, shortTime, timeText} from './StageTimes';
import {useNoCases} from './useDrill';

const b = block('trainer-drill');
const bt = block('trainer');

const retry = () => window.dispatchEvent(new CustomEvent('trainer:smart-reset'));

interface Props {
	mode: EndlessMode;
	/** The set it goes through, in place of the mode's category. */
	set?: StudySet;
	above?: TrainerCrumb[];
	settings: DrillChoices;
	onSettings: (settings: DrillChoices) => void;
}

export default function CasesScreen({mode, set, above, settings, onSettings}: Props) {
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();
	const category = endlessCategory(mode);
	const [round, tell] = useReducer(casesRound, settings.target, newCasesRound);
	/** The queue has this practice's cards. */
	const [dealt, setDealt] = useState(false);
	/** "Start over" reads the marks again. */
	const [restarts, setRestarts] = useState(0);
	const drilled = useDrilledCase();
	const noCases = useNoCases();
	const mask = useMaskTool();
	const tools = useCubeTools(retry);
	const cubeTools = shownCubeView(state, 'endless') === '3d' ? [tools.gyro, tools.camera] : [tools.gyro];
	// The strip's pictures are drawn from them.
	useLLPatternsReady();
	useIsometricPatternsReady();

	useEffect(() => {
		let alive = true;
		const read = set
			? Promise.resolve(endlessSetCards(set, readSetSelection(set.id)))
			: endlessCards(category!, settings.cases);
		read
			// Read, but without this category: only the public part of the library is on this device.
			.catch(() => [])
			.then((cards) => {
				if (!alive) return;
				if (cards.length === 0) {
					noCases();
					return;
				}
				dispatch({type: 'SET_CHECKED_ALGORITHMS', payload: cards});
				setDealt(true);
			});
		return () => {
			alive = false;
		};
	}, [category, set, settings.cases, restarts, dispatch, noCases]);

	// No time runs behind a window, or while the app is out of sight.
	const modals = useGeneral('modals');
	const modalOpen = Array.isArray(modals) && modals.length > 0;
	const phaseRef = useRef(state.smartPhase);
	phaseRef.current = state.smartPhase;
	useEffect(() => {
		// The case itself begins anew behind it (TrainerSmartCube).
		if (modalOpen) tell({type: 'pause'});
	}, [modalOpen]);
	useEffect(
		() =>
			onVisibilityChange(() => {
				tell({type: 'pause'});
				if (phaseRef.current === 'solving') retry();
			}),
		[]
	);

	// Ended in the middle of a case, its time still runs: the summary's "Practice these" could not change the mode.
	useEffect(() => {
		if (round.over) dispatch({type: 'RESET_TRAINING'});
	}, [round.over, dispatch]);

	const {solves} = round;
	const sum = useMemo(() => casesSummary(solves), [solves]);
	const clocks = casesClocks(round);
	const card = dealt ? state.currentAlgorithm : null;
	const connected = state.smartConnected && state.smartPuzzle === '333';
	const started = solves.length > 0 || round.startedAt !== null;
	const stage: DrillStage = round.over ? 'done' : connected || started ? 'run' : 'connect';
	const name = card && state.options.showCaseName ? caseTitle(card.name, t) : '';

	const recognition = t('trainer.drill.recognition');
	const execution = t('trainer.drill.execution');
	const total = t('trainer.drill.total');

	const strip = (
		<DrillStrip
			stage={stage}
			span={1}
			target={round.target}
			done={solves.length}
			finished={(place) => (
				<div key={place} className={bt('strip-tile')}>
					<StripPicture card={solves[place].case} />
					<StripTime ms={solves[place].totalMs} />
				</div>
			)}
			now={
				card && (
					<div key="now" className={bt('strip-tile', {now: true})} aria-current="step">
						<StripPicture card={card} now />
					</div>
				)
			}
			left={(count) => t('trainer.study.left', {count})}
			session={[
				{label: t('trainer.study.session'), value: t('cubes.solve_count', {count: sum.count, n: sum.count}), words: true},
				{label: t('trainer.study.average'), value: timeText(sum.total.mean)},
				{
					label: t('trainer.study.clean'),
					value: sum.count ? (
						<>
							{sum.clean}
							<span className={bt('strip-of')}>/{sum.count}</span>
						</>
					) : (
						'-'
					),
				},
			]}
		/>
	);

	const times = (
		<StageTimes
			title={t('trainer.drill.stage_times')}
			rows={[
				{label: recognition, stat: sum.recognition},
				{label: execution, stat: sum.execution},
				{label: total, stat: sum.total},
			]}
			solves={solves.map(({recognitionMs, executionMs}) => [recognitionMs ?? 0, executionMs])}
			legend={[recognition, execution]}
			tone={2}
		/>
	);

	const recent = (
		<RecentTimes
			solves={solves}
			columns={[
				{label: t('trainer.drill.case'), words: true, cell: (solve) => caseTitle(solve.case.name, t)},
				{label: recognition, cell: ({recognitionMs}) => shortTime(recognitionMs)},
				{label: execution, cell: ({executionMs}) => shortTime(executionMs)},
				{label: total, cell: ({totalMs}) => shortTime(totalMs)},
			]}
			all={stage === 'done'}
			tools={stage === 'run' ? [tools.retry, ...cubeTools, mask] : null}
		/>
	);

	return (
		<DrillFrame
			mode={mode}
			above={above}
			settings={settings}
			onChange={(next) => {
				onSettings(next);
				tell({type: 'target', target: next.target});
			}}
			stage={stage}
			started={started}
			name={name}
			picture={card}
			onFinish={solves.length ? () => tell({type: 'finish'}) : undefined}
			strip={strip}
			times={times}
			recent={recent}
		>
			{card && stage === 'run' && (
				<>
					{name && (
						<div className={`${bt('training-alg-bar')} ${b('bar')}`}>
							<div className={bt('case-name')}>
								<span className={`${bt('case-name-btn')} ${b('bar-name')}`}>{name}</span>
							</div>
						</div>
					)}
					{/* A cube that comes or goes begins the case anew. */}
					<TrainerSmartCube key={String(connected)} drilled={drilled} tell={tell} />
					<DrillTimer clock={clocks.total} />
					<StageRow
						cells={[
							{label: recognition, clock: clocks.recognition, active: clocks.recognition.from !== null},
							{label: execution, clock: clocks.execution, active: clocks.execution.from !== null},
						]}
					/>
					<ToolIcons
						tools={[tools.retry, mask]}
						hidden={cubeTools}
						running={round.startedAt !== null}
					/>
				</>
			)}
			{stage === 'done' && (
				<DrillSummary
					title={t('trainer.drill.solves_done', {count: sum.count})}
					mean={sum.total.mean}
					numbers={
						<StageRow
							cells={[
								{label: t('trainer.best'), text: timeText(sum.total.best), active: true},
								{label: t('trainer.drill.slowest'), text: timeText(sum.worstMs), active: true},
								{label: t('trainer.study.clean'), text: sum.clean, active: true},
							]}
						/>
					}
					lists={[
						{
							title: t('trainer.drill.slowest_cases', {n: sum.slowest.length}),
							cases: sum.slowest.map(({case: slow, ms}) => ({card: slow, ms, detail: <code>{slow.algorithm}</code>})),
						},
					]}
					set={set}
					onRestart={() => {
						setDealt(false);
						setRestarts((n) => n + 1);
						tell({type: 'restart', target: settings.target});
					}}
				/>
			)}
		</DrillFrame>
	);
}
