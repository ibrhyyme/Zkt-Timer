/**
 * StatsPanel: the times of the case on the study screen. Two parts, for the two sides of the cube:
 * the case's best, averages and chart, and its last solves with the screen's buttons under them. On
 * a phone the times stand under the timer.
 */
import React, {useMemo, useState, useCallback} from 'react';
import block from '../../../../styles/bem';
import {useTrainerContext} from '../../TrainerContext';
import {algToId, expandNotation} from '../../../../util/trainer/algorithm_engine';
import {
	getBestTime,
	getLastTimes,
	getEffectiveTime,
	averageOfFive,
	averageOfTwelve,
	rollingAo5,
	rollingAo12,
	resetTrainerSeason,
} from '../../hooks/useAlgorithmData';
import {useTrainerDb} from '../../../../util/hooks/useTrainerDb';
import {formatTrainerTime} from '../../../../util/trainer/trainer_time';
import {useTranslation} from 'react-i18next';
import {Trash} from 'phosphor-react';
import {StudyTools} from '../training_area/StudyTools';
import TrainerSolveInfo from './TrainerSolveInfo';
import TrainerTimeChart from './TrainerTimeChart';

const b = block('trainer');

const timeOrDash = (ms: number | null) => (ms ? formatTrainerTime(ms) : '-');

export default function StatsPanel() {
	const {t} = useTranslation();
	const {state} = useTrainerContext();
	const {currentAlgorithm} = state;
	const dbVersion = useTrainerDb();
	const [selectedSolveIndex, setSelectedSolveIndex] = useState<number | null>(null);

	const stats = useMemo(() => {
		if (!currentAlgorithm) return null;
		const algId = algToId(currentAlgorithm.algorithm);
		const records = getLastTimes(algId);
		const best = getBestTime(algId);
		const ao5 = averageOfFive(algId);
		const ao12 = averageOfTwelve(algId);

		// Expanded move count for TPS calculation
		const expandedCount = expandNotation(currentAlgorithm.algorithm)
			.split(/\s+/).filter(Boolean)
			.reduce((count: number, move: string) => count + (move.replace(/[()]/g, '').endsWith('2') ? 2 : 1), 0);

		// TPS from last solve time (not best, which may be corrupted)
		const lastRecord = records.length > 0 ? records[records.length - 1] : null;
		const lastEffective = lastRecord ? getEffectiveTime(lastRecord) : null;
		const tps = lastEffective && lastEffective >= 100 ? (expandedCount / (lastEffective / 1000)).toFixed(2) : null;
		const times = records.map(getEffectiveTime).filter((time): time is number => time !== null);

		return {records, times, best, ao5, ao12, tps, expandedCount, algId};
	}, [currentAlgorithm, dbVersion]);

	// Algoritma degistiginde secimi sifirla
	const prevAlgRef = React.useRef(currentAlgorithm?.algorithm);
	if (currentAlgorithm?.algorithm !== prevAlgRef.current) {
		prevAlgRef.current = currentAlgorithm?.algorithm;
		if (selectedSolveIndex !== null) setSelectedSolveIndex(null);
	}

	const handleReset = useCallback(() => {
		if (!stats) return;
		if (window.confirm(t('trainer.reset_season_confirm'))) {
			resetTrainerSeason(stats.algId);
			setSelectedSolveIndex(null);
		}
	}, [stats, t]);

	const handleSolveInfoClose = useCallback(() => {
		setSelectedSolveIndex(null);
	}, []);

	if (!currentAlgorithm || !stats) return null;

	const lastFive = stats.records.slice(-5).reverse();
	const totalLen = stats.records.length;
	const rows: [label: string, value: string | number][] = [
		[t('trainer.best'), timeOrDash(stats.best)],
		['Ao5', timeOrDash(stats.ao5)],
		['Ao12', timeOrDash(stats.ao12)],
		[t('cubes.col_solves'), totalLen],
		['TPS', stats.tps || '-'],
	];

	return (
		<>
			<section className={b('stats', {case: true})}>
				<h2 className={b('stats-title')}>{t('trainer.study.case_times')}</h2>
				<dl className={b('stats-rows')}>
					{rows.map(([label, value]) => (
						<div key={label}>
							<dt>{label}</dt>
							<dd>{value}</dd>
						</div>
					))}
				</dl>
				{stats.times.length > 1 && (
					<div className={b('stats-chart')}>
						<div className={b('stats-plot')}>
							<TrainerTimeChart times={stats.times} />
						</div>
						<div className={b('stats-legend')}>
							<span className={b('stats-line', {single: true})}>{t('year_review.events_single')}</span>
							<span className={b('stats-line', {ao5: true})}>Ao5</span>
							<span className={b('stats-line', {ao12: true})}>Ao12</span>
						</div>
					</div>
				)}
			</section>

			<section className={b('stats', {recent: true})}>
				<div className={b('stats-recent')}>
					<h2 className={b('stats-title')}>{t('trainer.recent_times')}</h2>
					<div className={b('stats-last')}>
						{totalLen === 0 ? (
							<p className={b('stats-empty')}>{t('trainer.no_stats')}</p>
						) : (
							<table className={b('stats-table')}>
								<thead>
									<tr>
										<th>#</th>
										<th>{t('solves_list.time')}</th>
										<th>Ao5</th>
										<th>Ao12</th>
										<th>TPS</th>
									</tr>
								</thead>
								<tbody>
									{lastFive.map((record, i) => {
										const actualIdx = totalLen - 1 - i;
										const effTime = getEffectiveTime(record);
										const tps = effTime && effTime >= 100 ? (stats.expandedCount / (effTime / 1000)).toFixed(1) : '-';

										return (
											<tr key={actualIdx} onClick={() => setSelectedSolveIndex(actualIdx)}>
												<td>{totalLen - i}</td>
												<td>{record.dnf ? 'DNF' : `${timeOrDash(effTime)}${record.p2 ? '+' : ''}`}</td>
												<td>{timeOrDash(rollingAo5(stats.records, actualIdx))}</td>
												<td>{timeOrDash(rollingAo12(stats.records, actualIdx))}</td>
												<td>{tps}</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						)}
					</div>
				</div>
				<button type="button" className={b('stats-reset', {none: totalLen === 0})} onClick={handleReset}>
					<Trash size={15} aria-hidden="true" />
					{t('trainer.reset_season')}
				</button>
				<StudyTools />
			</section>

			{selectedSolveIndex !== null && selectedSolveIndex < stats.records.length && (
				<TrainerSolveInfo
					record={stats.records[selectedSolveIndex]}
					index={selectedSolveIndex}
					algId={stats.algId}
					category={currentAlgorithm.category}
					onClose={handleSolveInfoClose}
					onDelete={handleSolveInfoClose}
				/>
			)}
		</>
	);
}
