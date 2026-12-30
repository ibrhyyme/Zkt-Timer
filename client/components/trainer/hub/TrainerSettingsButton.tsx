/** TrainerSettingsButton: the gear in a trainer header, opens the Algorithm Trainer's settings. */
import React from 'react';
import {useDispatch} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {GearSix} from 'phosphor-react';
import block from '../../../styles/bem';
import {openModal} from '../../../actions/general';
import TrainerSettingsModal from '../options/TrainerSettingsModal';
import {followsSmartCube} from '../../../util/trainer/study_mode';
import type {DrillSettingsProps} from '../drills/DrillSettings';
import {useTrainerContext} from '../TrainerContext';
import type {TrainerOptions} from '../types';

const bh = block('trainer-header');

interface Props {
	/** On a smart cube practice: its own settings, in place of what does not apply there. */
	drill?: DrillSettingsProps;
}

export default function TrainerSettingsButton({drill}: Props) {
	const {t} = useTranslation();
	const reduxDispatch = useDispatch();
	const {state, dispatch} = useTrainerContext();

	const openSettings = () => {
		// Modal is rendered at App root via Redux, so it stays outside TrainerProvider —
		// useTrainerContext() returns default no-op dispatch.
		// Prop drilling passes current options snapshot + onChange callback.
		const onOptionChange = <K extends keyof TrainerOptions>(key: K, value: TrainerOptions[K]) => {
			dispatch({type: 'SET_OPTIONS', payload: {[key]: value} as Partial<TrainerOptions>});
		};
		reduxDispatch(openModal(
			<TrainerSettingsModal
				initialOptions={state.options}
				onOptionChange={onOptionChange}
				drill={drill}
				smartCube={!!drill || followsSmartCube(state)}
			/>,
			{
				title: t('trainer.settings'),
				width: 560,
				compact: true,
			}
		));
	};

	return (
		<button
			type="button"
			className={bh('btn')}
			onClick={openSettings}
			title={t('trainer.settings')}
			aria-label={t('trainer.settings')}
		>
			<GearSix size={20} />
		</button>
	);
}
