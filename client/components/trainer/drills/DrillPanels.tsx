/** The right column of a practice (its last times and the cube's buttons), and the summary in the middle. */
import React from 'react';
import type {ReactNode} from 'react';
import {useDispatch} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {ArrowCounterClockwise, Compass, Crosshair, Play, Plus, Trash} from 'phosphor-react';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import {algToId} from '../../../util/trainer/algorithm_engine';
import {caseTitle} from '../../../util/trainer/case_rows';
import type {DrillCase} from '../../../util/trainer/drills/types';
import {checkedKey, startSetStudyPayload} from '../../../util/trainer/set_queue';
import type {StudySet} from '../../../lib/alg_sets/types';
import {getBestTime} from '../hooks/useAlgorithmData';
import LearnedButton from '../panels/training_area/LearnedButton';
import {ToolList} from '../panels/training_area/StudyTools';
import type {StudyTool} from '../panels/training_area/StudyTools';
import {openAddToSet} from '../sets/AddToSetSheet';
import {toAddItems} from '../sets/add_items';
import {useTrainerContext} from '../TrainerContext';
import {DrillPicture} from './DrillStrip';
import {timeText} from './StageTimes';

const b = block('trainer-drill');
const bt = block('trainer');

/** Solves in the list beside the cube, as on the study screen. */
const LAST = 5;

/** The cube's buttons. The cube on the screen listens for the gyro's event and shows the camera pad. */
export function useCubeTools(retry: () => void): {retry: StudyTool; gyro: StudyTool; camera: StudyTool} {
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();
	return {
		retry: {
			id: 'retry',
			label: t('trainer.smart_retry'),
			icon: <ArrowCounterClockwise size={20} />,
			onSelect: retry,
		},
		gyro: {
			id: 'gyro',
			label: t('trainer.smart_reset_gyro'),
			icon: <Compass size={20} />,
			onSelect: () => window.dispatchEvent(new CustomEvent('trainer:smart-gyro-reset')),
		},
		camera: {
			id: 'camera',
			label: t('trainer.smart_camera_angle'),
			icon: <Crosshair size={20} />,
			on: state.showCameraPad,
			onSelect: () => dispatch({type: 'SET_CAMERA_PAD', payload: !state.showCameraPad}),
		},
	};
}

export interface TimeColumn<T> {
	label: string;
	cell: (solve: T) => ReactNode;
	/** Left aligned, in the text face. */
	words?: boolean;
}

interface RecentProps<T> {
	/** The oldest first. */
	solves: T[];
	columns: TimeColumn<T>[];
	/** The summary lists them all and has no buttons. */
	all: boolean;
	tools: StudyTool[] | null;
	/** Deletes these times. Not where they are the cases' own times too. */
	onReset?: () => void;
}

export function RecentTimes<T extends {index: number}>({solves, columns, all, tools, onReset}: RecentProps<T>) {
	const {t} = useTranslation();
	const shown = (all ? [...solves] : solves.slice(-LAST)).reverse();
	const empty = solves.length === 0;

	return (
		<>
			<div className={`${bt('stats-recent')} ${b('recent', {empty, all})}`}>
				<h2 className={bt('stats-title')}>{t(all ? 'trainer.drill.all_times' : 'trainer.recent_times')}</h2>
				<div className={all ? undefined : bt('stats-last')}>
					{empty ? (
						<p className={bt('stats-empty')}>{t('trainer.drill.no_times')}</p>
					) : (
						<table className={b('table', {all})}>
							<thead>
								<tr>
									<th scope="col">#</th>
									{columns.map(({label, words}) => (
										<th key={label} scope="col" className={b('column', {words})}>
											{label}
										</th>
									))}
								</tr>
							</thead>
							<tbody>
								{shown.map((solve) => (
									<tr key={solve.index}>
										<td>{solve.index}</td>
										{columns.map(({label, cell, words}) => (
											<td key={label} className={b('column', {words})}>
												{cell(solve)}
											</td>
										))}
									</tr>
								))}
							</tbody>
						</table>
					)}
				</div>
			</div>
			{tools && (
				<>
					{onReset && (
						<button
							type="button"
							className={bt('stats-reset', {none: empty})}
							onClick={() => {
								if (window.confirm(t('trainer.drill.reset_confirm'))) onReset();
							}}
						>
							<Trash size={15} aria-hidden="true" />
							{t('trainer.reset_season')}
						</button>
					)}
					<ToolList tools={tools} />
				</>
			)}
		</>
	);
}

/** Goes on to study these cases with the smart cube; a set's stay in the set. */
export function useStudyThese(set?: StudySet): (cards: DrillCase[]) => void {
	const {dispatch} = useTrainerContext();
	return (cards) => {
		dispatch({type: 'SET_STUDY_MODE', payload: 'smart', remember: false});
		if (set) {
			dispatch({type: 'START_SET_STUDY', payload: startSetStudyPayload(set, getBestTime, cards.map(checkedKey))});
			return;
		}
		const items = cards.map((card) => ({...card, bestTime: getBestTime(algToId(card.algorithm))}));
		dispatch({type: 'START_STUDY', payload: {items, category: ''}});
	};
}

export interface SlowCase {
	card: DrillCase;
	ms: number;
	/** Lines under the name. */
	detail?: ReactNode;
}

/** One of the slowest cases, with its mark and "Add to set". */
function SlowRow({card, ms, detail}: SlowCase) {
	const {t} = useTranslation();
	const reduxDispatch = useDispatch();
	const {category, name, algorithm} = card;
	const addLabel = t('trainer.sets.add_to.button');

	return (
		<li className={b('case')}>
			<span className={b('case-picture')}>
				<DrillPicture card={card} />
			</span>
			<span className={b('case-body')}>
				<span className={b('case-name')}>{caseTitle(name, t)}</span>
				{detail && <span className={b('case-detail')}>{detail}</span>}
			</span>
			<span className={b('case-time')}>{timeText(ms)}</span>
			<span className={b('case-actions')}>
				<LearnedButton algorithm={algorithm} bare />
				<button
					type="button"
					className={bt('study-btn', {small: true, bare: true})}
					onClick={() => openAddToSet(reduxDispatch, t, toAddItems([{category, name, algorithm}]))}
					aria-label={addLabel}
					title={addLabel}
				>
					<Plus size={18} weight="bold" aria-hidden="true" />
				</button>
			</span>
		</li>
	);
}

interface SummaryProps {
	title: string;
	mean: number | null;
	/** Best, slowest and one more, as a StageRow. */
	numbers: ReactNode;
	lists: {title: string; cases: SlowCase[]}[];
	/** "Practice these" of a set stays in the set. */
	set?: StudySet;
	onRestart: () => void;
}

export function DrillSummary({title, mean, numbers, lists, set, onRestart}: SummaryProps) {
	const {t} = useTranslation();
	const studyThese = useStudyThese(set);
	const shown = lists.filter(({cases}) => cases.length > 0);
	const cards = shown.flatMap(({cases}) => cases.map(({card}) => card));

	return (
		<div className={b('summary')}>
			<h2 className={b('summary-title')}>{title}</h2>
			<p className={b('summary-label')}>{t('trainer.study.average')}</p>
			<p className={b('summary-mean')}>{timeText(mean)}</p>
			{numbers}
			<div className={b('lists', {two: shown.length > 1})}>
				{shown.map((list) => (
					<section key={list.title}>
						<h3 className={b('list-title')}>{list.title}</h3>
						<ul className={b('list')}>
							{list.cases.map((slow) => (
								<SlowRow key={checkedKey(slow.card)} {...slow} />
							))}
						</ul>
					</section>
				))}
			</div>
			<div className={b('summary-actions')}>
				{shown.length > 0 && (
					<Button primary iconFirst icon={<Play weight="fill" />} text={t('trainer.menu.study_these')} onClick={() => studyThese(cards)} />
				)}
				<Button gray iconFirst icon={<ArrowCounterClockwise />} text={t('trainer.drill.restart')} onClick={onRestart} />
			</div>
		</div>
	);
}
