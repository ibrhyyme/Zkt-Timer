/**
 * The study left last on this device, for the menu's "pick up where you left off".
 *
 * It holds the round as it stood: the order, the place in it and the times of the solved cases.
 * One record per account (or signed out), device only. Cases are kept by key (`category::name`)
 * without their algorithm, so a study picked up later runs the algorithm the user has by then.
 *
 * Pure and React free so the rules are testable in node.
 */
import type {
	CheckedAlgorithm,
	StartStudyPayload,
	StudyResume,
	TrainerSessionState,
} from '../../components/trainer/types';
import {checkedKey} from './set_queue';

const KEY_PREFIX = 'trainer_lastStudy:';

type StudyStore = Pick<Storage, 'getItem' | 'setItem'>;

export interface LastStudy {
	/** The set studied, or null for cards picked in the trainer. */
	set: {code: string; name: string} | null;
	/** The category page the study came from; '' when its cards come from several, or from a set. */
	category: string;
	/** Case keys in their unshuffled order. For a set: every row studied, also those the mode leaves out. */
	items: string[];
	round: StudyResume;
	/** When it was written (Date.now()). */
	at: number;
}

/** The record of the running study, or null while there is nothing worth coming back to. */
export function studyRecord(state: TrainerSessionState, now: number): LastStudy | null {
	const {activeSet, algorithmQueue, round, roundSolved} = state;
	if (state.view !== 'training' || algorithmQueue.length === 0) return null;
	// Opened and left without a solve: the study before it stays the last one.
	if (round === 1 && Object.keys(roundSolved).length === 0) return null;
	return {
		set: activeSet ? {code: activeSet.code, name: activeSet.name} : null,
		category: state.selectedCategory,
		items: (activeSet ? activeSet.items : state.checkedAlgorithms).map(checkedKey),
		round: {order: algorithmQueue.map(checkedKey), index: state.queueIndex, solved: roundSolved, round},
		at: now,
	};
}

export function writeLastStudy(store: StudyStore, userId: string | null | undefined, study: LastStudy): void {
	try {
		store.setItem(KEY_PREFIX + (userId || '_anon'), JSON.stringify(study));
	} catch {
		// Storage off or full: the menu simply offers nothing to continue.
	}
}

const isObject = (value: unknown): value is Record<string, any> =>
	!!value && typeof value === 'object' && !Array.isArray(value);
const isKeyList = (value: unknown): value is string[] =>
	Array.isArray(value) && value.length > 0 && value.every((key) => typeof key === 'string');
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

function isLastStudy(value: unknown): value is LastStudy {
	if (!isObject(value) || !isObject(value.round)) return false;
	const {set, round} = value;
	return (
		(set === null || (isObject(set) && typeof set.code === 'string' && typeof set.name === 'string')) &&
		typeof value.category === 'string' &&
		isKeyList(value.items) &&
		typeof value.at === 'number' &&
		isKeyList(round.order) &&
		isCount(round.index) &&
		round.index < round.order.length &&
		isCount(round.round) &&
		isObject(round.solved) &&
		Object.values(round.solved).every((time) => typeof time === 'number')
	);
}

/**
 * Reads the record; null when there is none or it is unreadable. Cases the library no longer has
 * (`has`) are left out and the place moves with them. A set's rows are not checked here: the set
 * itself is loaded before the study opens.
 */
export function readLastStudy(
	store: StudyStore,
	userId: string | null | undefined,
	has: (caseKey: string) => boolean
): LastStudy | null {
	let study: unknown;
	try {
		study = JSON.parse(store.getItem(KEY_PREFIX + (userId || '_anon')) || 'null');
	} catch {
		return null;
	}
	if (!isLastStudy(study)) return null;
	if (study.set) return study;

	const {order, index, solved, round} = study.round;
	const items = study.items.filter(has);
	const left = order.filter(has);
	if (items.length === 0 || left.length === 0) return null;
	return {
		...study,
		items,
		round: {
			order: left,
			index: Math.min(order.slice(0, index).filter(has).length, left.length - 1),
			solved: Object.fromEntries(Object.entries(solved).filter(([key]) => has(key))),
			round,
		},
	};
}

/** Nothing of the round is left to solve, or the next round has not begun: offer to study again. */
export function isRoundDone({order, index, solved}: StudyResume): boolean {
	if (index === 0 && !order.some((key) => key in solved)) return true;
	return order.slice(index).every((key) => key in solved);
}

/** START_STUDY for a record without a set: the round goes on, or a finished one starts over. */
export function startStudyPayload(
	study: LastStudy,
	cardOf: (caseKey: string) => CheckedAlgorithm | null | undefined
): StartStudyPayload {
	return {
		items: study.items.flatMap((key) => cardOf(key) ?? []),
		category: study.category,
		resume: isRoundDone(study.round) ? undefined : study.round,
	};
}
