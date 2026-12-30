/**
 * Attack: every case of a category once, in one time. The cube, the time and "Skip" are all there is on the
 * screen: no name, no moves, no "Fix". The case is followed by the study screen's cube, as in an endless
 * practice, so its time goes to the case's own times too.
 */
import React, {useEffect, useMemo, useReducer, useRef, useState} from 'react';
import type {CSSProperties, ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {Barbell, Play, SkipForward} from 'phosphor-react';
import block from '../../../styles/bem';
import {onVisibilityChange} from '../../../util/app-visibility';
import {useMe} from '../../../util/hooks/useMe';
import {isAttackRecord, keepAttack, readAttackRecords} from '../../../util/trainer/attack_record';
import {caseTitle} from '../../../util/trainer/case_rows';
import {shownCubeView} from '../../../util/trainer/cube_view';
import {attackClock, attackOver, attackResult, attackRound, newAttack} from '../../../util/trainer/drills/attack_round';
import type {AttackResult, AttackRound} from '../../../util/trainer/drills/attack_round';
import {endlessCards} from '../../../util/trainer/drills/create_drill';
import type {DrillCase, DrillClock} from '../../../util/trainer/drills/types';
import {useLLPatternsReady} from '../../../util/trainer/ll_patterns';
import {checkedKey} from '../../../util/trainer/set_queue';
import {studyCubeScale} from '../../../util/trainer/trainer_options_sync';
import Button, {CommonType} from '../../common/button/Button';
import LiveTime from '../../common/live_time/LiveTime';
import TrainerModeHeader from '../common/TrainerModeHeader';
import CubeConnectButton from '../hub/CubeConnectButton';
import TrainerSmartCube from '../panels/training_area/TrainerSmartCube';
import type {StudyTool} from '../panels/training_area/StudyTools';
import {useDrilledCase} from '../panels/training_area/useDrilledCase';
import {useTrainerContext} from '../TrainerContext';
import ConnectCube from './ConnectCube';
import type {AttackCategory} from './drill_modes';
import {useCubeTools, useStudyThese} from './DrillPanels';
import {DrillPicture} from './DrillStrip';
import {shortTime} from './StageTimes';
import {useNoCases} from './useDrill';
import '../panels/training_area/Study.scss';
import './Attack.scss';

const b = block('trainer-attack');
const bd = block('trainer-drill');
const bt = block('trainer');

export default function AttackScreen({category}: {category: AttackCategory}) {
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();
	const userId = useMe()?.id;
	const [round, tell] = useReducer(attackRound, 0, newAttack);
	const [attempt, setAttempt] = useState(1);
	/** The record as this attempt began. */
	const [best, setBest] = useState<number | null>(null);
	const drilled = useDrilledCase(true);
	const noCases = useNoCases();
	const {gyro, camera} = useCubeTools(() => undefined);
	// The result's pictures are drawn from them.
	useLLPatternsReady();

	useEffect(() => {
		let alive = true;
		endlessCards(category, 'all')
			.catch(() => [])
			.then((cards) => {
				if (!alive) return;
				if (cards.length === 0) {
					noCases();
					return;
				}
				dispatch({type: 'SET_CHECKED_ALGORITHMS', payload: cards});
				tell({type: 'deal', count: cards.length});
				setBest(readAttackRecords(localStorage, userId)[category] ?? null);
			});
		return () => {
			alive = false;
		};
	}, [category, attempt, userId, dispatch, noCases]);

	// The time goes on while the app is out of sight, but not in the case's own times: it begins anew.
	const phaseRef = useRef(state.smartPhase);
	phaseRef.current = state.smartPhase;
	useEffect(
		() =>
			onVisibilityChange(() => {
				if (phaseRef.current === 'solving') window.dispatchEvent(new CustomEvent('trainer:smart-reset'));
			}),
		[]
	);

	const result = useMemo(() => (attackOver(round) ? attackResult(round) : null), [round]);
	useEffect(() => {
		if (!result) return;
		keepAttack(localStorage, userId, category, result);
		// The next case was dealt already: to study others from here, none may be on the cube.
		dispatch({type: 'RESET_TRAINING'});
	}, [result, userId, category, dispatch]);

	const {cases, count, startedAt} = round;
	const card = count ? state.currentAlgorithm : null;
	const connected = state.smartConnected && state.smartPuzzle === '333';
	const running = !result && (connected || startedAt !== null || cases.length > 0);
	const toMenu = () => dispatch({type: 'SET_VIEW', payload: 'landing'});

	const pass = () => {
		// Solved this very moment, the next one is on its way.
		if (!card || state.smartPhase === 'completed') return;
		tell({type: 'pass', case: card, at: Date.now()});
		dispatch({type: 'ADVANCE_ALGORITHM'});
	};

	let todo = '';
	if (!connected) todo = t('trainer.drill.connect_title');
	else if (startedAt === null) todo = t('trainer.ble_make_first_move');

	return (
		<div className={`${bt('study')} ${b()}`}>
			<TrainerModeHeader
				trail={[{label: t('trainer.title'), onClick: toMenu}, {label: t('trainer.attack.title', {category})}]}
				onBack={toMenu}
				actions={running && !connected ? <CubeConnectButton /> : null}
			/>
			<div className={bt('training-area')}>
				{result && (
					<Result round={round} result={result} best={best} onAgain={() => setAttempt((n) => n + 1)} />
				)}
				{running && (
					<div
						className={b('play')}
						style={{'--study-cube-scale': studyCubeScale(state.options)} as CSSProperties}
					>
						<p className={b('count')}>
							{Math.min(cases.length + 1, count)} / {count}
						</p>
						<Steps round={round} />
						<div className={b('cube')}>
							{/* A cube that comes or goes begins the case anew. */}
							<TrainerSmartCube key={String(connected)} drilled={drilled} tell={tell} bare />
						</div>
						<p className={b('todo')}>{todo}</p>
						<BigTime clock={startedAt === null ? {from: null, ms: 0} : attackClock(round)} />
						<p className={b('line')}>{best !== null && t('trainer.attack.record', {time: shortTime(best)})}</p>
						<div className={b('buttons')}>
							<ToolButton tool={gyro} />
							<button type="button" className={b('pass')} onClick={pass}>
								<SkipForward size={18} weight="fill" aria-hidden="true" />
								{t('trainer.attack.pass')}
							</button>
							{shownCubeView(state, 'attack') === '3d' && <ToolButton tool={camera} />}
						</div>
					</div>
				)}
				{!result && !running && <ConnectCube picture={card} />}
			</div>
		</div>
	);
}

/** The time goes on: they change only how the cube is seen. */
function ToolButton({tool: {label, icon, on, onSelect}}: {tool: StudyTool}) {
	return (
		<button type="button" className={b('tool', {on})} onClick={onSelect} aria-label={label} title={label}>
			{icon}
		</button>
	);
}

/** One step for each case: done, passed (hollow), on the cube, to come. */
function Steps({round: {cases, count}}: {round: AttackRound}) {
	return (
		<div className={b('steps')} aria-hidden="true">
			{Array.from({length: count}, (_, i) => {
				const passed = cases[i]?.ms === null;
				return <span key={i} className={b('step', {done: i < cases.length && !passed, passed, now: i === cases.length})} />;
			})}
		</div>
	);
}

function BigTime({clock: {from, ms}, record}: {clock: DrillClock; record?: boolean}) {
	return (
		<LiveTime
			as="div"
			className={b('time', {record})}
			running={from !== null}
			read={() => shortTime(Date.now() - (from ?? 0))}
			text={shortTime(ms)}
		/>
	);
}

const secondsBetween = (a: number, b: number) => (Math.abs(a - b) / 1000).toFixed(2);

interface ResultProps {
	round: AttackRound;
	result: AttackResult;
	best: number | null;
	onAgain: () => void;
}

function Result({round, result, best, onAgain}: ResultProps) {
	const {t} = useTranslation();
	const studyThese = useStudyThese();
	const {ms, solved, passed, slowest} = result;
	const isRecord = isAttackRecord(result, best);
	const yours = best === null ? '' : t('trainer.attack.record', {time: shortTime(best)});

	let label = t(isRecord ? 'trainer.attack.new_record' : 'trainer.attack.all_done');
	let line = yours;
	if (passed.length > 0 || ms === null) {
		label = t('trainer.attack.some_done', {done: solved, total: round.count});
		line = `${t('trainer.attack.needs_all')} ${yours}`;
	} else if (best === null) {
		line = t('trainer.attack.first_record');
	} else if (ms !== best) {
		line = t(isRecord ? 'trainer.attack.faster' : 'trainer.attack.slower', {time: shortTime(best), seconds: secondsBetween(ms, best)});
	}

	return (
		<div className={b('result')}>
			<h2 className={b('label')}>{label}</h2>
			<BigTime clock={{from: null, ms}} record={isRecord} />
			<p className={b('line')}>{line}</p>
			<Steps round={round} />
			<div className={`${bd('lists', {two: passed.length > 0 && slowest.length > 0})} ${b('lists')}`}>
				{passed.length > 0 && (
					<CaseList title={t('trainer.attack.passed')}>
						{passed.map((card) => (
							<CaseRow key={checkedKey(card)} card={card} />
						))}
					</CaseList>
				)}
				{slowest.length > 0 && (
					<CaseList title={t('trainer.attack.slowest')}>
						{slowest.map(({case: card, ms: took}) => (
							<CaseRow key={checkedKey(card)} card={card} ms={took} />
						))}
					</CaseList>
				)}
			</div>
			<div className={bd('summary-actions')}>
				<Button large primary icon={<Play size={18} weight="fill" />} text={t('trainer.sets.retry')} onClick={onAgain} />
				<Button
					large
					theme={CommonType.GRAY}
					icon={<Barbell size={18} />}
					text={t(passed.length > 0 ? 'trainer.attack.learn_passed' : 'trainer.menu.study_these')}
					onClick={() => studyThese(passed.length > 0 ? passed : slowest.map(({case: card}) => card))}
				/>
			</div>
		</div>
	);
}

function CaseList({title, children}: {title: string; children: ReactNode}) {
	return (
		<section>
			<h3 className={bd('list-title')}>{title}</h3>
			<ul className={bd('list')}>{children}</ul>
		</section>
	);
}

function CaseRow({card, ms}: {card: DrillCase; ms?: number}) {
	const {t} = useTranslation();
	return (
		<li className={bd('case')}>
			<span className={bd('case-picture')}>
				<DrillPicture card={card} />
			</span>
			<span className={`${bd('case-body')} ${bd('case-name')}`}>{caseTitle(card.name, t)}</span>
			{ms !== undefined && <span className={bd('case-time')}>{shortTime(ms)}</span>}
		</li>
	);
}
