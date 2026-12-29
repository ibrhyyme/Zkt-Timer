import React, { useContext } from 'react';
import { Trash } from 'phosphor-react';
import { useTranslation } from 'react-i18next';
import block from '../../../styles/bem';
import { TimerContext } from '../Timer';
import Button from '../../common/button/Button';
import { useSolveDb } from '../../../util/hooks/useSolveDb';
import { fetchLastSolve } from '../../../db/solves/query';
import { toggleDnfSolveDb, togglePlusTwoSolveDb } from '../../../db/solves/operations';
import { deleteSolveDb } from '../../../db/solves/update';
import { useWarmup, warmupLocksSolve } from '../../../lib/warmup/store';
import { hapticNotification } from '../../../util/native-plugins';
import { getTimeString } from '../../../util/time';

const b = block('streamer-overlay');

/**
 * Streamer Mode on a phone: the last solve in one small row under the giant digits, to give it a
 * +2 or DNF or to delete it. Gone from inspection until the solve is over. A press on it never
 * reaches the timer (helpers/touch_target.ts).
 */
export default function StreamerLastSolve() {
	const { t } = useTranslation();
	const context = useContext(TimerContext);
	const warmup = useWarmup();

	useSolveDb();

	const solve = context.timeStartedAt || context.inInspection ? null : fetchLastSolve(context.solvesFilter);
	if (!solve) {
		return null;
	}

	// The newest saved solve is not the warm-up solve just made.
	const locked = warmupLocksSolve(warmup, solve.id);

	return (
		<div className={b('last')}>
			<span className={b('last-time', { dnf: solve.dnf, plusTwo: solve.plus_two })}>{getTimeString(solve.time)}</span>
			<Button
				small
				transparent
				text="+2"
				title={t('timer_modules.plus_two_penalty')}
				warning={solve.plus_two}
				disabled={locked}
				onClick={() => {
					hapticNotification('warning');
					togglePlusTwoSolveDb(solve);
				}}
			/>
			<Button
				small
				transparent
				text="DNF"
				title="DNF"
				danger={solve.dnf}
				disabled={locked}
				onClick={() => {
					hapticNotification('error');
					toggleDnfSolveDb(solve);
				}}
			/>
			<Button
				small
				transparent
				icon={<Trash weight="bold" />}
				title={t('timer_modules.delete_last_solve')}
				disabled={locked}
				onClick={() => {
					hapticNotification('error');
					deleteSolveDb(solve);
				}}
			/>
		</div>
	);
}
