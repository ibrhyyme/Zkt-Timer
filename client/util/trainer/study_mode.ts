/**
 * Study mode of the Algorithm Trainer (trainer-sets design 2.3): Standard or Smart Cube.
 *
 * The mode belongs to the study session, not to a set: the same set runs in both.
 *
 * `mode` is what the member picked, in the address and remembered as `lastMode`. Someone whose cube
 * is already connected does not have to pick: the switch goes to Smart Cube by itself for the study
 * (`smartAuto`, see goesSmartByItself). The switch, the screen and the timer all follow
 * shownStudyMode, so they never say different things.
 *
 * Pure and React free so the rules are testable in node.
 */
import type {StudyMode, TrainerSessionState} from '../../components/trainer/types';
import {canStudyWithSmartCube} from './set_queue';

export const STUDY_MODES: readonly StudyMode[] = ['standard', 'smart'];

export function isStudyMode(value: unknown): value is StudyMode {
	return value === 'standard' || value === 'smart';
}

/** `?mode=smart` / `?mode=standard` from a search string; anything else is "not set". */
export function parseStudyModeParam(search: string | null | undefined): StudyMode | null {
	if (!search) return null;
	const raw = new URLSearchParams(search).get('mode');
	return isStudyMode(raw) ? raw : null;
}

/** The mode to open with: the one asked for (URL), else the remembered one (`lastMode`), else Standard. */
export function resolveStudyMode(
	requested: StudyMode | null | undefined,
	remembered: StudyMode | null | undefined
): StudyMode {
	return requested ?? remembered ?? 'standard';
}

/** The mode the switch shows and the study runs in. */
export function shownStudyMode({mode, smartAuto}: Pick<TrainerSessionState, 'mode' | 'smartAuto'>): StudyMode {
	return mode === 'smart' || smartAuto ? 'smart' : 'standard';
}

/** The mode a trainer page works in: on the menu no trainer is open, so it is the remembered one. */
export function menuStudyMode(state: Pick<TrainerSessionState, 'mode' | 'smartAuto' | 'options'>): StudyMode {
	return state.mode ? shownStudyMode(state) : state.options.lastMode;
}

/** The trainer drills with a 3x3 only: a connected 2x2 cube stays on the link but is not used. */
const has3x3Cube = (state: TrainerSessionState) => state.smartConnected && state.smartPuzzle === '333';

/** The case on the screen is followed on the smart cube: its screen, and its timer. */
export function followsSmartCube(state: TrainerSessionState): boolean {
	const card = state.currentAlgorithm;
	return shownStudyMode(state) === 'smart' && has3x3Cube(state) && !!card && canStudyWithSmartCube(card.category);
}

/**
 * Standard is picked, but the switch stands on Smart Cube for this study: a cube is connected when
 * the study opens, or gets connected during it.
 *
 *  - Only while training: Smart Cube shortens the category list to the 3x3 ones.
 *  - Only when the cube can turn every case: the others would drop out of the queue unasked.
 *  - Not against the member's hand (`standardPicked`), and not under a running timer.
 *  - Once there it stays, also while the cube is away: that is where it is connected again.
 */
export function goesSmartByItself(state: TrainerSessionState): boolean {
	if (state.mode !== 'standard' || state.view !== 'training' || state.standardPicked) return false;
	const connects = has3x3Cube(state) && (state.timerState === 'IDLE' || state.timerState === 'STOPPED');
	if (!state.smartAuto && !connects) return false;
	const cards = state.activeSet?.items ?? state.checkedAlgorithms;
	return cards.length > 0 && cards.every((card) => canStudyWithSmartCube(card.category));
}
