/**
 * HeaderStudySwitch: the study mode switch as the Algorithm Trainer header draws it
 * (trainer-sets 2.2). Elsewhere it sits on a row of its own (studySwitchPlacement).
 */
import React from 'react';
import {useTrainerContext} from '../TrainerContext';
import {useGeneral} from '../../../util/hooks/useGeneral';
import {studySwitchPlacement} from './hub_rules';
import StudyModeSwitch from './StudyModeSwitch';

export default function HeaderStudySwitch() {
	const {state} = useTrainerContext();
	const mobileMode = useGeneral('mobile_mode');
	const placement = studySwitchPlacement(state.view, mobileMode);

	return placement === 'header' ? <StudyModeSwitch /> : null;
}
