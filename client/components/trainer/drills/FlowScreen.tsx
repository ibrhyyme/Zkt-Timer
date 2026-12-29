/** OLL to PLL: the PLL is the one the OLL left, on the same cube. The times stay on this screen. */
import React, {useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Eye, EyeSlash} from 'phosphor-react';
import block from '../../../styles/bem';
import {useSettings} from '../../../util/hooks/useSettings';
import {caseTitle} from '../../../util/trainer/case_rows';
import {createFlowDrill} from '../../../util/trainer/drills/create_drill';
import {flowSummary} from '../../../util/trainer/drills/summary';
import type {FlowSolve} from '../../../util/trainer/drills/types';
import ScrambleMoveList, {isGreenBaseColor} from '../../timer/time_display/timer_scramble/smart_scramble/ScrambleMoveList';
import {sequenceMatchStatus} from '../../timer/time_display/timer_scramble/smart_scramble/scramble_move_state';
import {ToolIcons} from '../panels/training_area/StudyTools';
import type {StudyTool} from '../panels/training_area/StudyTools';
import {useTrainerContext} from '../TrainerContext';
import {DRILL_PICTURE} from './drill_modes';
import type {DrillChoices} from './drill_settings';
import DrillCube from './DrillCube';
import DrillFrame from './DrillFrame';
import type {DrillStage} from './DrillFrame';
import {DrillSummary, RecentTimes, useCubeTools} from './DrillPanels';
import DrillStrip, {StripPicture, StripTime} from './DrillStrip';
import {DrillTimer, StageRow, StageTimes, shortTime, timeText} from './StageTimes';
import {useDrill, useDrillView} from './useDrill';

const b = block('trainer-drill');
const bt = block('trainer');

const NO_SOLVES: FlowSolve[] = [];

interface Props {
	settings: DrillChoices;
	onSettings: (settings: DrillChoices) => void;
}

export default function FlowScreen({settings, onSettings}: Props) {
	const {t} = useTranslation();
	const {state} = useTrainerContext();
	const drill = useDrill(() => createFlowDrill({target: settings.target}));
	const view = useDrillView(drill);
	const [asked, setAsked] = useState(false);
	const [showMoves, setShowMoves] = useState(false);
	const tools = useCubeTools(() => drill?.retry());
	// Green-based themes: a done move is confirmed in blue.
	const useBlueMatch = isGreenBaseColor(useSettings('text_color'));

	const solves = view?.solves ?? NO_SOLVES;
	const sum = useMemo(() => flowSummary(solves), [solves]);
	const connected = state.smartConnected && state.smartPuzzle === '333';
	const started = solves.length > 0 || (!!view && view.status !== 'ready');
	const stage: DrillStage = view?.status === 'done' ? 'done' : connected || started ? 'run' : 'connect';

	const recognition = t('trainer.drill.recognition');
	const execution = t('trainer.drill.execution');
	const total = t('trainer.drill.total');
	const current = view && (view.phase === 'oll' ? view.oll : view.pll);
	// Before its first turn only the step is named: the name would do the recognizing.
	const name = view ? (view.named && current ? caseTitle(current.name, t) : view.phase === 'oll' ? 'OLL' : 'PLL') : '';

	const mask: StudyTool = {
		id: 'mask',
		label: showMoves ? t('trainer.hide_moves') : t('trainer.show_moves'),
		icon: showMoves ? <Eye size={20} /> : <EyeSlash size={20} />,
		on: showMoves,
		onSelect: () => setShowMoves(!showMoves),
	};

	const strip = (
		<DrillStrip
			stage={stage}
			span={2}
			target={view ? view.target : settings.target}
			done={solves.length}
			finished={(place) => {
				const {oll, ollMs, pll} = solves[place];
				return (
					<div key={place} className={b('pair')}>
						<div className={bt('strip-tile')}>
							<StripPicture card={oll} />
							<StripTime ms={ollMs} />
						</div>
						<div className={bt('strip-tile')}>
							<StripPicture card={pll?.case ?? null} text="PLL" />
							{pll && <StripTime ms={pll.recognitionMs + pll.solveMs} />}
						</div>
					</div>
				);
			}}
			now={
				view && (
					<div key="now" className={b('pair')} aria-current="step">
						<div className={bt('strip-tile', {now: view.phase === 'oll'})}>
							<StripPicture card={view.oll} now={view.phase === 'oll'} />
							{view.phase !== 'oll' && <StripTime ms={view.phases.oll.ms ?? 0} />}
						</div>
						<div className={bt('strip-tile', {now: view.phase !== 'oll'})}>
							<StripPicture card={view.phase === 'oll' ? null : view.pll} text="PLL" now={view.phase !== 'oll'} />
						</div>
					</div>
				)
			}
			left={(count) => t('trainer.drill.solves_left', {count})}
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
				{label: 'OLL', stat: sum.oll},
				{label: t('trainer.drill.pll_recognition'), stat: sum.recognition},
				{label: t('trainer.drill.pll_execution'), stat: sum.pll},
				{label: total, stat: sum.total},
			]}
			solves={solves.map(({ollMs, pll}) => [ollMs, pll?.recognitionMs ?? 0, pll?.solveMs ?? 0])}
			legend={['OLL', recognition, execution]}
			tone={1}
		/>
	);

	const recent = (
		<RecentTimes
			solves={solves}
			columns={[
				{label: 'OLL', cell: ({ollMs}) => shortTime(ollMs)},
				{label: recognition, cell: ({pll}) => shortTime(pll?.recognitionMs ?? null)},
				{label: execution, cell: ({pll}) => shortTime(pll?.solveMs ?? null)},
				{label: total, cell: ({totalMs}) => shortTime(totalMs)},
			]}
			all={stage === 'done'}
			tools={stage === 'run' ? [tools.retry, tools.gyro, tools.camera, mask] : null}
			onReset={() => drill?.restart()}
		/>
	);

	return (
		<DrillFrame
			mode="oll-to-pll"
			settings={settings}
			onChange={(next) => {
				onSettings(next);
				drill?.set({target: next.target});
			}}
			stage={stage}
			started={started}
			name={name}
			picture={DRILL_PICTURE['oll-to-pll']}
			onFinish={solves.length ? () => drill?.finish() : undefined}
			strip={strip}
			times={times}
			recent={recent}
		>
			{drill && view && stage === 'run' && (
				<>
					<div className={`${bt('training-alg-bar')} ${b('bar')}`}>
						<div className={bt('case-name')}>
							<span className={`${bt('case-name-btn')} ${b('bar-name')}`}>{name}</span>
						</div>
					</div>
					<DrillCube drill={drill} mode="oll-to-pll" onAsked={setAsked} />
					<div className={bt('smart-rows')}>
						<div className={bt('smart-moves', {hidden: !showMoves})}>
							<ScrambleMoveList
								moves={view.line.moves}
								matchStatus={sequenceMatchStatus(view.line.moves.length, view.line.done, view.line.tone ?? undefined)}
								useBlueMatch={useBlueMatch}
							/>
						</div>
					</div>
					<div className={bt('study-line')}>
						{view.line.fix.length > 0 ? (
							<span className={bt('smart-correction')}>{t('trainer.smart_fix', {moves: view.line.fix.join(' ')})}</span>
						) : view.status === 'ready' && !asked ? (
							<span className={bt('timer-hint')}>
								{t(connected ? 'trainer.ble_make_first_move' : 'trainer.drill.connect_title')}
							</span>
						) : null}
					</div>
					<DrillTimer clock={view.clock} />
					<StageRow
						cells={[
							{label: 'OLL', clock: view.phases.oll, active: view.phase === 'oll'},
							{
								label: t('trainer.drill.pll_recognition'),
								clock: view.phases.recognition,
								active: view.phase === 'recognition',
							},
							{label: t('trainer.drill.pll_execution'), clock: view.phases.pll, active: view.phase === 'pll'},
						]}
					/>
					<ToolIcons
						tools={[tools.retry, mask]}
						hidden={[tools.gyro, tools.camera]}
						running={view.status === 'running'}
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
							title: t('trainer.drill.slowest_of', {n: sum.slowestOll.length, name: 'OLL'}),
							cases: sum.slowestOll.map((slow) => ({card: slow.case, ms: slow.ms})),
						},
						{
							title: t('trainer.drill.slowest_of', {n: sum.slowestPll.length, name: 'PLL'}),
							cases: sum.slowestPll.map(({case: card, ms, recognitionMs, solveMs}) => ({
								card,
								ms,
								detail: t('trainer.drill.pll_split', {recognition: shortTime(recognitionMs), execution: shortTime(solveMs)}),
							})),
						},
					]}
					onRestart={() => drill?.restart()}
				/>
			)}
		</DrillFrame>
	);
}
