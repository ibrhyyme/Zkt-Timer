/**
 * SessionStrip: the line over the study screen. The place in the round, the round's cases (solved
 * ones with a tick and their time, the ones still to come by their number only) with the arrows at
 * both ends, and what was solved since the study opened. With a single case there is no round: its
 * last times stand there instead.
 */
import React, {useMemo, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {CaretLeft, CaretRight, Check} from 'phosphor-react';
import block from '../../../../styles/bem';
import {useTrainerContext} from '../../TrainerContext';
import CasePattern from '../../common/CasePattern';
import {getEffectiveTime, getLastTimes} from '../../hooks/useAlgorithmData';
import {useTrainerDb} from '../../../../util/hooks/useTrainerDb';
import useIsomorphicLayoutEffect from '../../../../util/hooks/useIsomorphicLayoutEffect';
import {algToId} from '../../../../util/trainer/algorithm_engine';
import {checkedKey} from '../../../../util/trainer/set_queue';
import {stripWindow} from '../../../../util/trainer/strip_window';
import {followsSmartCube} from '../../../../util/trainer/study_mode';
import {formatTrainerTime} from '../../../../util/trainer/trainer_time';
import type {CheckedAlgorithm, CubeFace} from '../../types';

const b = block('trainer');

/** How many of a single case's last times are shown. */
const LAST_TIMES = 5;

function outerWidth(el: Element): number {
	const {marginLeft, marginRight} = getComputedStyle(el);
	return el.getBoundingClientRect().width + parseFloat(marginLeft) + parseFloat(marginRight);
}

interface Props {
	/** How the cases are drawn, as on the study screen. */
	topFace: CubeFace;
	frontFace: CubeFace;
}

export default function SessionStrip({topFace, frontFace}: Props) {
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();
	const {algorithmQueue: queue, currentAlgorithm, queueIndex, round, roundSolved, session} = state;
	const dbVersion = useTrainerDb();
	const running = state.timerState === 'RUNNING';
	const single = queue.length <= 1;

	// How many squares fit next to each other. Measured, their size and gap are the stylesheet's.
	const rowRef = useRef<HTMLDivElement>(null);
	const [fits, setFits] = useState(0);
	useIsomorphicLayoutEffect(() => {
		const row = rowRef.current;
		const box = row?.parentElement;
		if (!row || !box) return undefined;
		const measure = () => {
			const tile = row.firstElementChild?.getBoundingClientRect().width || 0;
			const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
			const arrows = [...box.children].reduce((width, el) => (el === row ? width : width + outerWidth(el)), 0);
			if (tile) setFits(Math.floor((box.clientWidth - arrows + gap) / (tile + gap)));
		};
		measure();
		if (typeof ResizeObserver === 'undefined') return undefined;
		const observer = new ResizeObserver(measure);
		observer.observe(box);
		return () => observer.disconnect();
	}, [single, !currentAlgorithm]);

	const lastTimes = useMemo(() => {
		if (!single || !currentAlgorithm) return [];
		return getLastTimes(algToId(currentAlgorithm.algorithm)).slice(-LAST_TIMES);
	}, [single, currentAlgorithm, dbVersion]);

	if (!currentAlgorithm) return null;

	const solves = t('cubes.solve_count', {count: session.solves, n: session.solves});
	const average = session.solves > 0 ? formatTrainerTime(session.time / session.solves) : '-';
	const left = queue.length - queueIndex - 1;
	const {start, end, more} = stripWindow(queue.length, queueIndex, fits);

	const picture = (card: CheckedAlgorithm) => (
		<span className={b('strip-picture')}>
			<CasePattern category={card.category} algorithm={card.algorithm} topFace={topFace} frontFace={frontFace} fit />
		</span>
	);
	const now = (
		<div key="now" className={b('strip-tile', {now: true})} aria-current="step">
			{picture(currentAlgorithm)}
			<span className={b('strip-below')}>{t('trainer.study.now')}</span>
		</div>
	);
	const tile = (card: CheckedAlgorithm, place: number) => {
		if (place === queueIndex) return now;
		if (place > queueIndex) {
			return (
				<div key={place} className={b('strip-tile')}>
					<span className={b('strip-box')}>{place + 1}</span>
				</div>
			);
		}
		const time: number | undefined = roundSolved[checkedKey(card)];
		return (
			<div key={place} className={b('strip-tile')}>
				{picture(card)}
				{time !== undefined && (
					<>
						<span className={b('strip-tick')}>
							<Check size={9} weight="bold" />
						</span>
						<span className={b('strip-below', {time: true})}>{formatTrainerTime(time)}</span>
					</>
				)}
			</div>
		);
	};
	const arrow = (to: 'prev' | 'next', off = false) => (
		<button
			type="button"
			className={b('strip-arrow', {off})}
			onClick={() => dispatch({type: to === 'prev' ? 'PREVIOUS_ALGORITHM' : 'ADVANCE_ALGORITHM'})}
			disabled={off || running}
			aria-label={t(to === 'prev' ? 'trainer.study.previous_case' : 'trainer.study.next_case')}
		>
			{to === 'prev' ? <CaretLeft size={20} weight="bold" /> : <CaretRight size={20} weight="bold" />}
		</button>
	);

	return (
		<div className={b('strip')}>
			<div className={b('strip-place')}>
				{single ? (
					<>
						<span className={b('strip-single')}>{t('trainer.study.single_case')}</span>
						<span className={b('strip-left')}>{solves}</span>
					</>
				) : (
					<>
						<span className={b('strip-count')}>
							{queueIndex + 1}/{queue.length}
						</span>
						{round > 1 && <span className={b('strip-round')}>{t('trainer.study.round', {n: round})}</span>}
						<span className={b('strip-left')}>
							{left > 0 ? t('trainer.study.left', {count: left}) : t('trainer.study.last_case')}
						</span>
					</>
				)}
			</div>

			<div className={b('strip-cases')}>
				{!single && arrow('prev', queueIndex === 0)}
				<div ref={rowRef} className={b('strip-row', {single})}>
					{single ? (
						<>
							{lastTimes.map((record, i) => (
								<div key={i} className={b('strip-tile')}>
									<span className={b('strip-box')}>
										{record.dnf ? 'DNF' : formatTrainerTime(getEffectiveTime(record) ?? 0)}
									</span>
								</div>
							))}
							{now}
						</>
					) : (
						<>
							{queue.slice(start, end).map((card, i) => tile(card, start + i))}
							{more > 0 && (
								<div key="more" className={b('strip-tile')}>
									<span className={b('strip-box')}>+{more}</span>
								</div>
							)}
						</>
					)}
				</div>
				{!single && arrow('next')}
			</div>

			<dl className={b('strip-session')}>
				<div className={b('strip-solves')}>
					<dt>{t('trainer.study.session')}</dt>
					<dd>{solves}</dd>
				</div>
				<div>
					<dt>{t('trainer.study.average')}</dt>
					<dd className={b('strip-number')}>{average}</dd>
				</div>
				{followsSmartCube(state) && (
					<div>
						<dt>{t('trainer.study.clean')}</dt>
						<dd className={b('strip-number')}>
							{session.followed > 0 ? session.clean : '-'}
							{session.followed > 0 && <span className={b('strip-of')}>/{session.followed}</span>}
						</dd>
					</div>
				)}
			</dl>
		</div>
	);
}
