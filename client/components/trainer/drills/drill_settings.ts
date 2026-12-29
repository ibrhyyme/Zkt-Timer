/**
 * How the practices were set the last time: one set of choices for all of them, as the settings window
 * shows it. On this device only.
 */
import {F2L_SLOTS} from '../../../util/trainer/case_rows';
import {DRILL_TARGETS} from '../../../util/trainer/drills/types';
import type {DrillTarget, F2LSettings} from '../../../util/trainer/drills/types';

const KEY = 'trainer_drill';

/** Which cases an endless practice brings (F2L makes its own): the learned ones, or the whole category. */
export type DrillCases = 'learned' | 'all';

/** Every practice's: OLL to PLL reads the target only, the slots are endless F2L's. */
export interface DrillChoices extends F2LSettings {
	cases: DrillCases;
}

/**
 * As it is stored: the target under a new name. Until 2026-12-29 every change wrote the old default of 25
 * as `target` too, chosen or not, so that one is not read.
 */
type Stored = Omit<DrillChoices, 'target'> & {goal: DrillTarget};

export function readDrillChoices(): DrillChoices {
	let saved: Partial<Stored> = {};
	try {
		saved = JSON.parse(localStorage.getItem(KEY) || '{}') ?? {};
	} catch {
		// Unreadable: the defaults.
	}
	const {goal, openSlots, cases} = saved;
	const slots = F2L_SLOTS.filter((slot) => Array.isArray(openSlots) && openSlots.includes(slot));
	return {
		target: goal !== undefined && DRILL_TARGETS.includes(goal) ? goal : null,
		openSlots: slots.length ? slots : [...F2L_SLOTS],
		cases: cases === 'all' ? 'all' : 'learned',
	};
}

export function writeDrillChoices({target, ...choices}: DrillChoices) {
	try {
		const stored: Stored = {...choices, goal: target};
		localStorage.setItem(KEY, JSON.stringify(stored));
	} catch {
		// Full or blocked storage: they last for the visit.
	}
}
