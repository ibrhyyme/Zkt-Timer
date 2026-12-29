/** Endless F2L: a finished pair is replaced at once, so the cube never stops. The times stay on this screen. */
import React, {useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import {createF2LDrill} from '../../../util/trainer/drills/create_drill';
import {f2lSummary} from '../../../util/trainer/drills/summary';
import type {F2LPair} from '../../../util/trainer/drills/types';
import {ToolIcons} from '../panels/training_area/StudyTools';
import {useTrainerContext} from '../TrainerContext';
import {DRILL_PICTURE} from './drill_modes';
import type {DrillChoices} from './drill_settings';
import DrillCube from './DrillCube';
import DrillFrame from './DrillFrame';
import type {DrillStage} from './DrillFrame';
import {DrillSummary, RecentTimes, useCubeTools} from './DrillPanels';
import DrillStrip, {StripPicture, StripTime} from './DrillStrip';
import PairDetail, {movesText, pairLabel} from './PairDetail';
import {DrillTimer, StageRow, StageTimes, shortTime, timeText} from './StageTimes';
import {useDrill, useDrillView} from './useDrill';

const b = block('trainer-drill');
const bt = block('trainer');

const NO_PAIRS: F2LPair[] = [];

interface Props {
	settings: DrillChoices;
	onSettings: (settings: DrillChoices) => void;
}

export default function F2LScreen({settings, onSettings}: Props) {
	const {t} = useTranslation();
	const {state} = useTrainerContext();
	const drill = useDrill(() => createF2LDrill(settings));
	const view = useDrillView(drill);
	const [asked, setAsked] = useState(false);
	const tools = useCubeTools(() => drill?.retry());
	const cubeTools = [tools.retry, tools.gyro, tools.camera];

	const pairs = view?.pairs ?? NO_PAIRS;
	const broken = view?.broken ?? 0;
	const sum = useMemo(() => f2lSummary(pairs, broken), [pairs, broken]);
	const connected = state.smartConnected && state.smartPuzzle === '333';
	const started = pairs.length > 0 || (!!view && view.status !== 'ready');
	const stage: DrillStage = view?.status === 'done' ? 'done' : connected || started ? 'run' : 'connect';

	const wait = t('trainer.drill.wait');
	const execution = t('trainer.drill.execution');
	const total = t('trainer.drill.total');

	const strip = (
		<DrillStrip
			stage={stage}
			span={1}
			target={view ? view.target : settings.target}
			done={pairs.length}
			finished={(place) => {
				const pair = pairs[place];
				return (
					<PairDetail key={place} pair={pair}>
						<button type="button" className={`${bt('strip-tile')} ${b('tile')}`} aria-label={pairLabel(pair, t)}>
							<StripPicture card={pair.case} text={String(pair.index)} />
							<StripTime ms={pair.totalMs} />
						</button>
					</PairDetail>
				);
			}}
			now={
				view && (
					<div key="now" className={bt('strip-tile', {now: true})} aria-current="step">
						<StripPicture card={null} text={String(view.index)} now />
					</div>
				)
			}
			left={(count) => t('trainer.drill.pairs_left', {count})}
			session={[
				{label: t('trainer.study.session'), value: t('trainer.drill.pair_count', {count: sum.count}), words: true},
				{label: t('trainer.study.average'), value: timeText(sum.total.mean)},
				{label: t('trainer.best'), value: timeText(sum.total.best)},
			]}
		/>
	);

	const times = (
		<StageTimes
			title={t('trainer.drill.per_pair')}
			rows={[
				{label: wait, stat: sum.wait},
				{label: execution, stat: sum.solve},
				{label: total, stat: sum.total},
			]}
			solves={pairs.map(({waitMs, solveMs}) => [waitMs ?? 0, solveMs])}
			legend={[wait, execution]}
			tone={2}
		/>
	);

	const recent = (
		<RecentTimes
			solves={pairs}
			columns={[
				{
					label: t('trainer.drill.case'),
					words: true,
					cell: (pair) => (
						<PairDetail pair={pair}>
							<button type="button" className={b('case-link')}>
								{pairLabel(pair, t)}
							</button>
						</PairDetail>
					),
				},
				{label: wait, cell: ({waitMs}) => shortTime(waitMs)},
				{label: execution, cell: ({solveMs}) => shortTime(solveMs)},
				{label: total, cell: ({totalMs}) => shortTime(totalMs)},
			]}
			all={stage === 'done'}
			tools={stage === 'run' ? cubeTools : null}
			onReset={() => drill?.restart()}
		/>
	);

	return (
		<DrillFrame
			mode="endless-f2l"
			settings={settings}
			onChange={(next) => {
				onSettings(next);
				drill?.set(next);
			}}
			stage={stage}
			started={started}
			picture={DRILL_PICTURE['endless-f2l']}
			onFinish={pairs.length ? () => drill?.finish() : undefined}
			strip={strip}
			times={times}
			recent={recent}
		>
			{drill && view && stage === 'run' && (
				<>
					<DrillCube drill={drill} mode="endless-f2l" onAsked={setAsked} />
					<div className={bt('study-line')}>
						{view.status === 'broken' ? (
							<span className={b('warning')} role="alert">
								{t('trainer.drill.broken')}
							</span>
						) : view.status === 'ready' && !asked ? (
							<span className={bt('timer-hint')}>
								{t(connected ? 'trainer.ble_make_first_move' : 'trainer.drill.connect_title')}
							</span>
						) : null}
					</div>
					<DrillTimer clock={view.clock} />
					<StageRow
						cells={[
							{label: wait, clock: view.phases.wait, active: view.status === 'running' && view.phase === 'wait'},
							{label: execution, clock: view.phases.solve, active: view.status === 'running' && view.phase === 'solve'},
						]}
					/>
					<ToolIcons tools={cubeTools} running={view.status === 'running'} />
				</>
			)}
			{stage === 'done' && (
				<DrillSummary
					title={t('trainer.drill.pairs_done', {count: sum.count})}
					mean={sum.total.mean}
					numbers={
						<StageRow
							cells={[
								{label: t('trainer.best'), text: timeText(sum.total.best), active: true},
								{label: t('trainer.drill.slowest'), text: timeText(sum.worstMs), active: true},
								{label: t('trainer.drill.broken_count'), text: sum.broken, active: true},
							]}
						/>
					}
					lists={[
						{
							title: t('trainer.drill.slowest_cases', {n: sum.slowest.length}),
							cases: sum.slowest.map(({case: card, ms, turns, caseTurns}) => ({
								card,
								ms,
								detail: (
									<>
										<code>{card.algorithm}</code>
										<span>{movesText(t, turns, caseTurns)}</span>
									</>
								),
							})),
						},
					]}
					onRestart={() => drill?.restart()}
				/>
			)}
		</DrillFrame>
	);
}
