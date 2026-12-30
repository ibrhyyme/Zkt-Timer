/**
 * DrillStrip: the study screen's strip for a practice without a stop. How many are done, the
 * finished ones with their times, the one on the cube, numbers for what follows. The arrows only
 * leaf back through the finished ones, the cube goes on.
 */
import React, {useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {CaretLeft, CaretRight, Check} from 'phosphor-react';
import block from '../../../styles/bem';
import CasePattern from '../common/CasePattern';
import {useStripRoom} from '../panels/training_area/useStripRoom';
import {useTrainerContext} from '../TrainerContext';
import {getEffectiveOrientation} from '../../../util/trainer/algorithm_engine';
import {stripRun} from '../../../util/trainer/drills/strip_run';
import type {DrillCase, DrillTarget} from '../../../util/trainer/drills/types';
import type {DrillStage} from './DrillFrame';
import {shortTime} from './StageTimes';

const b = block('trainer-drill');
const bt = block('trainer');

export function DrillPicture({card}: {card: DrillCase}) {
	const {topFace, frontFace} = getEffectiveOrientation(useTrainerContext().state.options);
	return <CasePattern category={card.category} algorithm={card.algorithm} topFace={topFace} frontFace={frontFace} fit />;
}

/** What stands in a finished square and in the current one. */
export function StripPicture({card, text, now}: {card: DrillCase | null; text?: string; now?: boolean}) {
	const {t} = useTranslation();
	return (
		<>
			{card ? (
				<span className={bt('strip-picture')}>
					<DrillPicture card={card} />
				</span>
			) : (
				<span className={bt('strip-box')}>{text}</span>
			)}
			{now && <span className={bt('strip-below')}>{t('trainer.study.now')}</span>}
		</>
	);
}

export function StripTime({ms}: {ms: number}) {
	return (
		<>
			<span className={bt('strip-tick')}>
				<Check size={9} weight="bold" />
			</span>
			<span className={bt('strip-below', {time: true})}>{shortTime(ms)}</span>
		</>
	);
}

interface Props {
	stage: DrillStage;
	/** Squares of one solve: OLL and PLL are two. */
	span: 1 | 2;
	target: DrillTarget;
	done: number;
	/** A finished one by its place, and the one on the cube. */
	finished: (place: number) => ReactNode;
	now: ReactNode;
	/** "18 solves left" */
	left: (count: number) => string;
	session: {label: string; value: ReactNode; words?: boolean}[];
}

export default function DrillStrip({stage, span, target, done, finished, now, left, session}: Props) {
	const {t} = useTranslation();
	const rowRef = useRef<HTMLDivElement>(null);
	// With a cube connected already the first square comes with the first case.
	const room = useStripRoom(rowRef, [!now]);
	const [back, setBack] = useState<number | null>(null);
	const until = back !== null && back < done ? back : null;
	// Started over.
	if (back !== until) setBack(until);
	const over = stage === 'done';
	const waiting = stage === 'connect';
	const toCome = target === null ? null : Math.max(0, target - done - 1);
	const place = over || waiting ? done : done + 1;
	const {start, end, next} = stripRun({...room, span, done, left: toCome, over, until});
	const first = place + 1;

	const arrow = (to: 'prev' | 'next') => {
		const off = to === 'prev' ? start === 0 : until === null;
		return (
			<button
				type="button"
				className={bt('strip-arrow', {off})}
				onClick={() => setBack(to === 'prev' ? start : end + (end - start) < done ? end + (end - start) : null)}
				disabled={off}
				aria-label={t(to === 'prev' ? 'trainer.drill.earlier' : 'trainer.drill.later')}
			>
				{to === 'prev' ? <CaretLeft size={20} weight="bold" /> : <CaretRight size={20} weight="bold" />}
			</button>
		);
	};

	return (
		<div className={bt('strip')}>
			<div className={bt('strip-place')}>
				<span className={bt('strip-count')}>{target === null ? place : `${place}/${target}`}</span>
				<span className={bt('strip-left')}>
					{over ? t('trainer.drill.over') : target === null ? t('trainer.drill.endless') : left(target - place)}
				</span>
			</div>

			<div className={`${bt('strip-cases')} ${b('strip', {pairs: span === 2, still: waiting})}`}>
				{arrow('prev')}
				<div ref={rowRef} className={bt('strip-row')}>
					{Array.from({length: end - start}, (_, i) => finished(start + i))}
					{until === null && !over && !waiting ? now : null}
					{/* One square at least: the row is measured by it. */}
					{Array.from({length: waiting ? next + 1 : over ? 0 : next}, (_, i) => (
						<div key={`next-${first + i}`} className={bt('strip-tile')}>
							<span className={bt('strip-box')}>{first + i}</span>
						</div>
					))}
				</div>
				{arrow('next')}
			</div>

			<dl className={bt('strip-session')}>
				{session.map(({label, value, words}, i) => (
					<div key={label} className={i ? undefined : bt('strip-solves')}>
						<dt>{label}</dt>
						<dd className={words ? undefined : bt('strip-number')}>{value}</dd>
					</div>
				))}
			</dl>
		</div>
	);
}
