/**
 * How the practices were set the last time: one set of choices for all of them, as the settings window
 * shows it. On this device only.
 */
import {F2L_SLOTS} from '../../../util/trainer/case_rows';
import {DRILL_TARGETS} from '../../../util/trainer/drills/types';
import type {F2LSettings} from '../../../util/trainer/drills/types';

const KEY = 'trainer_drill';

/** Which cases an endless practice brings (F2L makes its own): the learned ones, or the whole category. */
export type DrillCases = 'learned' | 'all';

/** Every practice's: OLL to PLL reads the target only, the slots are endless F2L's. */
export interface DrillChoices extends F2LSettings {
	cases: DrillCases;
}

export function readDrillChoices(): DrillChoices {
	let saved: Partial<DrillChoices> = {};
	try {
		saved = JSON.parse(localStorage.getItem(KEY) || '{}') ?? {};
	} catch {
		// Unreadable: the defaults.
	}
	const {target, openSlots, cases} = saved;
	const slots = F2L_SLOTS.filter((slot) => Array.isArray(openSlots) && openSlots.includes(slot));
	return {
		target: target !== undefined && DRILL_TARGETS.includes(target) ? target : 25,
		openSlots: slots.length ? slots : [...F2L_SLOTS],
		cases: cases === 'all' ? 'all' : 'learned',
	};
}

export function writeDrillChoices(choices: DrillChoices) {
	try {
		localStorage.setItem(KEY, JSON.stringify(choices));
	} catch {
		// Full or blocked storage: they last for the visit.
	}
}
