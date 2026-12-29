/** The times of a practice's stages: the row under the big time, the table and the chart beside the cube. */
import React from 'react';
import type {ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import LiveTime from '../../common/live_time/LiveTime';
import {formatTrainerTime} from '../../../util/trainer/trainer_time';
import type {DrillClock, MeanAndBest} from '../../../util/trainer/drills/types';

const b = block('trainer-drill');
const bt = block('trainer');

export const timeText = (ms: number | null) => (ms === null ? '-' : formatTrainerTime(ms));
/** Two decimals, for squares and narrow columns. */
export const shortTime = (ms: number | null) => (ms === null ? '-' : formatTrainerTime(ms).slice(0, -1));

/** The big time. */
export function DrillTimer({clock}: {clock: DrillClock}) {
	const {from, ms} = clock;
	return (
		<div className={`${bt('timer', {running: from !== null})} ${b('timer')}`}>
			<LiveTime
				as="div"
				className={bt('timer-value')}
				running={from !== null}
				read={() => formatTrainerTime(Date.now() - (from ?? 0))}
				text={formatTrainerTime(ms ?? 0)}
			/>
		</div>
	);
}

export interface StageCell {
	label: string;
	clock?: DrillClock;
	/** In place of a clock. */
	text?: ReactNode;
	active?: boolean;
}

export function StageRow({cells}: {cells: StageCell[]}) {
	return (
		<dl className={b('stages')}>
			{cells.map(({label, clock, text, active}) => (
				<div key={label} className={b('stage', {active})}>
					<dt>{label}</dt>
					<dd>
						{clock ? (
							<LiveTime
								running={clock.from !== null}
								read={() => formatTrainerTime(Date.now() - (clock.from ?? 0))}
								text={timeText(clock.ms)}
							/>
						) : (
							text
						)}
					</dd>
				</div>
			))}
		</dl>
	);
}

/** The chart's own units; it is stretched to the column. */
const CHART = {width: 290, height: 112, bar: 16, slots: 12, last: 50};

interface StageTimesProps {
	title: string;
	/** The last row is the total. */
	rows: {label: string; stat: MeanAndBest}[];
	/** Each solve's stages in ms, the oldest first. */
	solves: number[][];
	legend: string[];
	/** Number of the first stage's colour. */
	tone: number;
}

export function StageTimes({title, rows, solves, legend, tone}: StageTimesProps) {
	const {t} = useTranslation();
	const shown = solves.slice(-CHART.last);
	const top = Math.max(1, ...shown.map((stages) => stages.reduce((sum, ms) => sum + ms, 0)));
	const step = CHART.width / Math.max(CHART.slots, shown.length);
	const wide = Math.min(CHART.bar, step * 0.72);

	return (
		<>
			<div className={b('means')}>
				<h2 className={bt('stats-title')}>{title}</h2>
				<table className={b('table', {means: true})}>
					<thead>
						<tr>
							<td />
							<th scope="col">{t('trainer.study.average')}</th>
							<th scope="col">{t('trainer.best')}</th>
						</tr>
					</thead>
					<tbody>
						{rows.map(({label, stat}) => (
							<tr key={label}>
								<th scope="row">{label}</th>
								<td>{timeText(stat.mean)}</td>
								<td>{timeText(stat.best)}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			<div className={b('chart')}>
				{/* The table and the list have the numbers. */}
				<svg viewBox={`0 0 ${CHART.width} ${CHART.height}`} aria-hidden="true">
					{shown.map((stages, i) => {
						let y = CHART.height;
						return stages.map((ms, stage) => {
							const high = (ms / top) * (CHART.height - 4);
							y -= high;
							return high > 0 ? (
								<rect
									key={`${i}-${stage}`}
									className={b('chart-bar', {[`tone-${tone + stage}`]: true})}
									x={i * step}
									y={y}
									width={wide}
									height={Math.max(1, high - 1.5)}
								/>
							) : null;
						});
					})}
					<line className={b('chart-floor')} x1="0" x2={CHART.width} y1={CHART.height - 0.5} y2={CHART.height - 0.5} />
				</svg>
				<div className={b('legend')}>
					{legend.map((label, stage) => (
						<span key={label} className={b('legend-item', {[`tone-${tone + stage}`]: true})}>
							{label}
						</span>
					))}
				</div>
			</div>
		</>
	);
}
