/**
 * StudyModeSwitch: Standard / Smart Cube switch of the Algorithm Trainer (trainer-sets 2.3).
 *
 * The mode belongs to the study, not to a set: the same set runs in both. A tap sends
 * SET_STUDY_MODE, which changes only the mode (view and queue stay; a running set study re-filters
 * its cards in TrainerProvider) and remembers it as `lastMode`. Locked while the timer runs. With a
 * cube connected it can stand on Smart Cube without a tap (shownStudyMode).
 *
 * Variants: `segmented` (two separate buttons in the style of the Stats page's All / Smart Cube
 * toggle: icon tile + label, the active one filled with the primary colour; header, the mobile
 * row under the header and the set page) and `chip` (one small button in the mobile training
 * header that flips the mode).
 */
import React from 'react';
import {useTranslation} from 'react-i18next';
import {Timer, BluetoothConnected} from 'phosphor-react';
import block from '../../../styles/bem';
import {useTrainerContext} from '../TrainerContext';
import {shownStudyMode} from '../../../util/trainer/study_mode';
import type {StudyMode} from '../types';
import '../common/TrainerAccents.scss';
import './TrainerHub.scss';

const b = block('trainer-mode-switch');

interface Props {
	variant?: 'segmented' | 'chip';
	/** Stretch to the container width (mobile row, set page). */
	block?: boolean;
}

export default function StudyModeSwitch({variant = 'segmented', block: fullWidth = false}: Props) {
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();

	const current = shownStudyMode(state);
	const running = state.timerState === 'RUNNING';

	// Only the Algorithm Trainer has study modes.
	if (state.mode !== 'standard' && state.mode !== 'smart') return null;

	const pick = (target: StudyMode) => {
		if (target !== current) dispatch({type: 'SET_STUDY_MODE', payload: target});
	};

	const runningTitle = running ? t('trainer.study_mode.running_locked') : undefined;

	if (variant === 'chip') {
		const target: StudyMode = current === 'smart' ? 'standard' : 'smart';
		const label = current === 'smart' ? t('trainer.study_mode.smart_short') : t('trainer.study_mode.standard');
		return (
			<button
				type="button"
				className={b('chip', {smart: current === 'smart'})}
				onClick={() => pick(target)}
				disabled={running}
				title={runningTitle}
				aria-label={t('trainer.study_mode.switch_to', {
					mode: target === 'smart' ? t('trainer.study_mode.smart') : t('trainer.study_mode.standard'),
				})}
			>
				{current === 'smart' ? <BluetoothConnected size={15} weight="bold" /> : <Timer size={15} weight="bold" />}
				<span>{label}</span>
			</button>
		);
	}

	return (
		<div
			className={b({block: fullWidth, disabled: running})}
			role="radiogroup"
			aria-label={t('trainer.study_mode.label')}
			title={runningTitle}
		>
			<button
				type="button"
				role="radio"
				aria-checked={current === 'standard'}
				className={b('side', {active: current === 'standard', standard: true})}
				onClick={() => pick('standard')}
				disabled={running}
			>
				<span className={b('side-icon')}>
					<Timer size={17} weight="bold" />
				</span>
				<span className={b('side-label')}>{t('trainer.study_mode.standard')}</span>
			</button>
			<button
				type="button"
				role="radio"
				aria-checked={current === 'smart'}
				className={b('side', {active: current === 'smart', smart: true})}
				onClick={() => pick('smart')}
				disabled={running}
			>
				<span className={b('side-icon')}>
					<BluetoothConnected size={17} weight="bold" />
				</span>
				<span className={b('side-label')}>{t('trainer.study_mode.smart')}</span>
			</button>
		</div>
	);
}
