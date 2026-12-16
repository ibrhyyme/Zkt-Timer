import React, { useContext } from 'react';
import { useTranslation } from 'react-i18next';
import './TouchStartLine.scss';
import block from '../../../styles/bem';
import { TimerContext } from '../Timer';
import { useFirstRun } from '../../../lib/first_run/store';
import { useSettings } from '../../../util/hooks/useSettings';

const b = block('touch-start-line');

/**
 * One line under the digits that walks a newcomer through their first touch solve: hold,
 * let go, tap to stop. It answers what the finger does and is gone for good after that solve.
 * TimeDisplay renders it on the phone layout only.
 */
export default function TouchStartLine() {
	const { t } = useTranslation();
	const { canStart, timeStartedAt, finalTime } = useContext(TimerContext);
	const firstRun = useFirstRun();
	// Inspection changes what a touch does; whoever turned it on knows the timer.
	const inspectionOn = useSettings('inspection');
	const timerType = useSettings('timer_type');

	if (!firstRun?.newcomer || firstRun.solves > 0) return null;
	if (timerType !== 'keyboard' || inspectionOn) return null;
	// Stopped, and the solve is about to be saved.
	if (finalTime > 0 && !timeStartedAt) return null;

	let text = t('first_run.hold');
	if (timeStartedAt) text = t('first_run.stop');
	else if (canStart) text = t('first_run.release');

	return (
		<div className={b()}>
			<span className={b('text')}>{text}</span>
		</div>
	);
}
