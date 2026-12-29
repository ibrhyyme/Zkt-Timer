/**
 * Algorithm Trainer reducer (standard and smart study, category selection and set study).
 *
 * Kept apart from TrainerContext.tsx (which owns persistence and the smart cube bridge) so the
 * state rules are testable in node. Side effects stay out: the one exception is the existing
 * `trainer_mode` write of SET_MODE / SET_VIEW landing, guarded for environments without storage.
 *
 * Card identity is `category::name` (checkedKey). Algorithm text is not unique: the library has
 * cases in different categories with the same algorithm (PLL Y perm and 2-Look PLL No Matching),
 * and a mixed set can hold both. Statistics still key by the text (algToId), on purpose.
 */
import type {
	CheckedAlgorithm,
	SmartPhase,
	StudyResume,
	StudySession,
	TrainerAction,
	TrainerMode,
	TrainerOptions,
	TrainerSessionState,
	TrainerView,
} from './types';
import {algToId} from '../../util/trainer/algorithm_engine';
import {canStudyWithSmartCube, checkedKey, filterForMode} from '../../util/trainer/set_queue';
import {goesSmartByItself} from '../../util/trainer/study_mode';
import {applyTrainerOptions, ORDER_OPTION_KEYS} from '../../util/trainer/trainer_options_sync';
import {isDrillMode} from './drills/drill_modes';
import {averageOfFive, getEffectiveTime, getFailCount, getLastTimes} from './hooks/useAlgorithmData';

export const SMART_DEFAULTS = {
	smartConnected: false,
	smartPuzzle: '333' as '333' | '222',
	standardPicked: false,
	smartConnecting: false,
	smartScanning: false,
	smartScanError: null as string | null,
	smartBattery: null as number | null,
	smartPhase: 'idle' as SmartPhase,
	matchedMoveCount: 0,
	totalExpectedMoves: 0,
	badAlg: [] as string[],
	showCameraPad: false,
};

const SMART_RESET = {
	smartPhase: 'idle' as SmartPhase,
	matchedMoveCount: 0,
	totalExpectedMoves: 0,
	badAlg: [] as string[],
};

const FIRST_ROUND = {
	round: 1,
	queueIndex: 0,
	roundSolved: {} as Record<string, number>,
};

const NO_SOLVES: StudySession = {solves: 0, time: 0, followed: 0, clean: 0};

export function createTrainerState(
	options: TrainerOptions,
	nav: {mode: TrainerMode | null; view: TrainerView; pendingSetCode?: string | null}
): TrainerSessionState {
	return {
		view: nav.view,
		mode: nav.mode,
		selectedCategory: '',
		selectedSubsets: [],
		checkedAlgorithms: [],
		algorithmQueue: [],
		currentAlgorithm: null,
		...FIRST_ROUND,
		session: NO_SOLVES,
		activeSet: null,
		pendingSetCode: nav.pendingSetCode ?? null,
		smartAuto: false,
		timerState: 'IDLE',
		currentTimerValue: 0,
		timerStartedAt: 0,
		userAlg: [],
		originalUserAlg: [],
		isMoveMasked: false,
		options,
		...SMART_DEFAULTS,
	};
}

/**
 * How slow a case is: its Ao5, or the mean of the valid times among its last five solves when
 * there is no Ao5 (fewer solves, or a DNF in them). A case without a time counts as the slowest.
 */
function slowness(algId: string): number {
	const ao5 = averageOfFive(algId);
	if (ao5 !== null) return ao5;
	const times = getLastTimes(algId)
		.slice(-5)
		.map(getEffectiveTime)
		.filter((time): time is number => time !== null);
	return times.length ? times.reduce((sum, time) => sum + time, 0) / times.length : Infinity;
}

/**
 * Puts cards in the order the settings ask for: failed first and slow first (failed decides,
 * slow breaks its ties), else random, else as given. `notFirst` is the card that closed the
 * previous round, so the same case never comes twice in a row.
 */
export function buildQueue(
	algorithms: CheckedAlgorithm[],
	options: TrainerOptions,
	notFirst: CheckedAlgorithm | null = null
): CheckedAlgorithm[] {
	let queue = [...algorithms];

	if (options.prioritizeFailed || options.prioritizeSlow) {
		// The numbers come from storage: read them once per card, not once per comparison.
		queue = queue
			.map((card) => {
				const algId = algToId(card.algorithm);
				return {
					card,
					fails: options.prioritizeFailed ? getFailCount(algId) : 0,
					time: options.prioritizeSlow ? slowness(algId) : 0,
				};
			})
			.sort((a, b) => b.fails - a.fails || (a.time === b.time ? 0 : b.time - a.time))
			.map(({card}) => card);
	} else if (options.randomOrder) {
		for (let i = queue.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[queue[i], queue[j]] = [queue[j], queue[i]];
		}
	}

	if (queue.length > 1 && indexOfCard(queue, notFirst) === 0) {
		const j = options.randomOrder ? 1 + Math.floor(Math.random() * (queue.length - 1)) : 1;
		[queue[0], queue[j]] = [queue[j], queue[0]];
	}
	return queue;
}

/** The settings the queue is put in order by. A practice without a stop brings its cases at random, whatever they say. */
function orderOptions({mode, options}: TrainerSessionState): TrainerOptions {
	return isDrillMode(mode) ? {...options, randomOrder: true, prioritizeSlow: false, prioritizeFailed: false} : options;
}

type RoundState = Pick<
	TrainerSessionState,
	'algorithmQueue' | 'currentAlgorithm' | 'round' | 'queueIndex' | 'roundSolved'
>;

function newRound(
	cards: CheckedAlgorithm[],
	options: TrainerOptions,
	round = 1,
	notFirst: CheckedAlgorithm | null = null
): RoundState {
	const queue = buildQueue(cards, options, notFirst);
	return {
		...FIRST_ROUND,
		round,
		algorithmQueue: queue,
		// A new object: the smart cube screen starts a case when the card's reference changes.
		currentAlgorithm: queue[0] ? {...queue[0]} : null,
	};
}

/**
 * The running round with other cards or another order. Everything up to the current card and
 * every solved card keeps its place; only the cards still to come are put in order again.
 */
function rebuildRound(state: TrainerSessionState, cards: CheckedAlgorithm[], options: TrainerOptions): RoundState {
	// Still choosing on the category page: nothing to keep.
	if (state.view !== 'training') return newRound(cards, options);

	const {roundSolved, round, currentAlgorithm} = state;
	const isSolved = (card: CheckedAlgorithm) => checkedKey(card) in roundSolved;
	const byKey = new Map(cards.map((card) => [checkedKey(card), card]));
	const kept = state.algorithmQueue.flatMap((card) => byKey.get(checkedKey(card)) ?? []);
	const keptKeys = new Set(kept.map(checkedKey));
	const added = cards.filter((card) => !keptKeys.has(checkedKey(card)));
	// Cards that come back (Smart Cube to Standard) after being solved in this round go in front.
	const queue = [...added.filter(isSolved), ...kept, ...added.filter((card) => !isSolved(card))];

	const at = indexOfCard(queue, currentAlgorithm);
	const stays = queue.map((card, i) => i <= at || isSolved(card));
	const inPlay = new Set(queue.filter((_, i) => !stays[i]).map(checkedKey));
	const next = buildQueue(cards.filter((card) => inPlay.has(checkedKey(card))), options);
	const algorithmQueue = queue.map((card, i) => (stays[i] ? card : next.shift()!));
	if (at !== -1) return {algorithmQueue, currentAlgorithm, round, queueIndex: at, roundSolved};

	// The current card is gone: on to the first one not solved yet.
	const open = algorithmQueue.findIndex((card) => !isSolved(card));
	if (open === -1) return newRound(cards, options, algorithmQueue.length ? round + 1 : round);
	return {algorithmQueue, currentAlgorithm: {...algorithmQueue[open]}, round, queueIndex: open, roundSolved};
}

/** Opens a round where it was left. Cards that joined since come last, cards that are gone are skipped. */
function resumeRound(cards: CheckedAlgorithm[], options: TrainerOptions, resume: StudyResume): RoundState {
	const byKey = new Map(cards.map((card) => [checkedKey(card), card]));
	const known = new Set(resume.order);
	const queue = [
		...resume.order.flatMap((key) => byKey.get(key) ?? []),
		...cards.filter((card) => !known.has(checkedKey(card))),
	];
	// The first unsolved card from the saved place on; the ones skipped before it wait for the next round.
	const ahead = new Set(resume.order.slice(0, resume.index));
	const at = queue.findIndex((card) => !ahead.has(checkedKey(card)) && !(checkedKey(card) in resume.solved));
	if (at === -1) return newRound(cards, options, resume.round + 1);
	return {
		algorithmQueue: queue,
		currentAlgorithm: {...queue[at]},
		round: resume.round,
		queueIndex: at,
		roundSolved: resume.solved,
	};
}

/** Moves to a place of the round. */
function goTo(state: TrainerSessionState, index: number): TrainerSessionState {
	const card = state.algorithmQueue[index];
	return {
		...state,
		// A new object even for the same card, see newRound.
		currentAlgorithm: card ? {...card} : null,
		queueIndex: index,
		timerState: 'IDLE',
		currentTimerValue: 0,
		...SMART_RESET,
	};
}

/** Everything a study session holds; cleared when the session ends. */
const CLEARED_STUDY = {
	currentAlgorithm: null,
	checkedAlgorithms: [] as CheckedAlgorithm[],
	algorithmQueue: [] as CheckedAlgorithm[],
	...FIRST_ROUND,
	session: NO_SOLVES,
	activeSet: null,
	pendingSetCode: null,
	timerState: 'IDLE' as const,
	currentTimerValue: 0,
	userAlg: [] as string[],
	originalUserAlg: [] as string[],
	...SMART_RESET,
};

function writeTrainerMode(mode: TrainerMode | null) {
	try {
		if (mode) localStorage.setItem('trainer_mode', mode);
		else localStorage.removeItem('trainer_mode');
	} catch {
		// No storage (private mode, node): the URL carries the mode anyway.
	}
}

function indexOfCard(queue: CheckedAlgorithm[], card: CheckedAlgorithm | null): number {
	if (!card) return -1;
	const key = checkedKey(card);
	return queue.findIndex((a) => checkedKey(a) === key);
}

export function trainerReducer(state: TrainerSessionState, action: TrainerAction): TrainerSessionState {
	const next = reduce(state, action);
	const smartAuto = goesSmartByItself(next);
	return smartAuto === next.smartAuto ? next : {...next, smartAuto};
}

function reduce(state: TrainerSessionState, action: TrainerAction): TrainerSessionState {
	switch (action.type) {
		case 'SET_CATEGORY':
			return {
				...state,
				selectedCategory: action.payload,
				selectedSubsets: [],
				checkedAlgorithms: [],
				algorithmQueue: [],
				currentAlgorithm: null,
				...FIRST_ROUND,
				session: NO_SOLVES,
				activeSet: null,
				pendingSetCode: null,
				timerState: 'IDLE',
				currentTimerValue: 0,
			};

		case 'SET_SUBSETS':
			return {...state, selectedSubsets: action.payload};

		case 'SET_CHECKED_ALGORITHMS':
			return {
				...state,
				checkedAlgorithms: action.payload,
				...newRound(action.payload, orderOptions(state)),
				timerState: 'IDLE',
				currentTimerValue: 0,
			};

		case 'ADD_CHECKED_ALGORITHM': {
			const updated = [...state.checkedAlgorithms, action.payload];
			return {...state, checkedAlgorithms: updated, ...rebuildRound(state, updated, state.options)};
		}

		case 'REMOVE_CHECKED_ALGORITHM': {
			const key = action.payload;
			const updated = state.checkedAlgorithms.filter((a) => checkedKey(a) !== key);
			return {...state, checkedAlgorithms: updated, ...rebuildRound(state, updated, state.options)};
		}

		case 'SET_CURRENT_ALGORITHM':
			return {
				...state,
				currentAlgorithm: action.payload,
				queueIndex: Math.max(0, indexOfCard(state.algorithmQueue, action.payload)),
				timerState: 'IDLE',
				currentTimerValue: 0,
				...SMART_RESET,
			};

		case 'SET_ALGORITHM_QUEUE':
			return {
				...state,
				algorithmQueue: action.payload,
				queueIndex: Math.max(0, indexOfCard(action.payload, state.currentAlgorithm)),
			};

		case 'SET_TIMER_STATE': {
			// Both timers put the final time in currentTimerValue before they report STOPPED.
			const solved = action.payload === 'STOPPED' && state.timerState === 'RUNNING' ? state.currentAlgorithm : null;
			if (!solved) return {...state, timerState: action.payload};
			const {solves, time, followed, clean} = state.session;
			return {
				...state,
				timerState: action.payload,
				roundSolved: {...state.roundSolved, [checkedKey(solved)]: state.currentTimerValue},
				session: {
					solves: solves + 1,
					time: time + state.currentTimerValue,
					followed: followed + (action.clean === undefined ? 0 : 1),
					clean: clean + (action.clean ? 1 : 0),
				},
			};
		}

		case 'SET_TIMER_VALUE':
			return {...state, currentTimerValue: action.payload};

		case 'START_TIMER':
			return {...state, timerState: 'RUNNING', currentTimerValue: 0, timerStartedAt: action.payload};

		case 'SET_USER_ALG':
			return {...state, userAlg: action.payload};

		case 'SET_ORIGINAL_USER_ALG':
			return {...state, originalUserAlg: action.payload};

		case 'SET_MOVE_MASKED':
			return {...state, isMoveMasked: action.payload};

		case 'SET_MODE':
			// Entering a trainer (from the hub, or another entry). A running set study ends here.
			// The Algorithm Trainer opens on its category list; the other trainers own their views.
			writeTrainerMode(action.payload);
			return {
				...state,
				// A practice's cards are not the member's pick on a category page.
				...(isDrillMode(state.mode) && CLEARED_STUDY),
				mode: action.payload,
				view: action.payload === 'standard' || action.payload === 'smart' ? 'catalog' : 'selection',
				activeSet: null,
				pendingSetCode: null,
				standardPicked: false,
			};

		case 'SET_STUDY_MODE': {
			// The mode switch: the mode changes, the queue stays. A set study re-filters its cards in
			// TrainerProvider (filterForMode), not here. Locked while the timer runs.
			if (state.timerState === 'RUNNING') return state;
			const mode = action.payload;
			const byHand = action.remember !== false;
			const remember = byHand && state.options.lastMode !== mode;
			const standardPicked = byHand ? mode === 'standard' && state.smartConnected : state.standardPicked;
			const smartAuto = !byHand && state.smartAuto;
			const same =
				state.mode === mode && standardPicked === state.standardPicked && smartAuto === state.smartAuto;
			if (same && !remember) return state;
			// A smart cube cannot run this category: back to the list in the same step, or the
			// address (still this category's) and the view pull against each other.
			const leavesCategory =
				mode === 'smart' &&
				state.view === 'selection' &&
				!!state.selectedCategory &&
				!canStudyWithSmartCube(state.selectedCategory);
			return {
				...state,
				mode,
				standardPicked,
				smartAuto,
				view: leavesCategory ? 'catalog' : state.view,
				options: remember ? {...state.options, lastMode: mode} : state.options,
			};
		}

		case 'START_SET_STUDY': {
			const {set, items, resume} = action.payload;
			const cards = filterForMode(items, state.mode);
			return {
				...state,
				...CLEARED_STUDY,
				view: 'training',
				// A set study has no selector category; the toolbar reads the card's category first.
				selectedCategory: '',
				selectedSubsets: [],
				activeSet: {...set, items},
				checkedAlgorithms: cards,
				...(resume ? resumeRound(cards, state.options, resume) : newRound(cards, state.options)),
			};
		}

		case 'START_STUDY': {
			const {items, category, resume} = action.payload;
			return {
				...state,
				...CLEARED_STUDY,
				view: 'training',
				selectedCategory: category,
				selectedSubsets: [],
				checkedAlgorithms: items,
				...(resume ? resumeRound(items, state.options, resume) : newRound(items, state.options)),
			};
		}

		case 'SET_STUDY_ROWS': {
			if (!state.activeSet) return state;
			const cards = action.payload;
			const next = {...state, checkedAlgorithms: cards, ...rebuildRound(state, cards, state.options)};
			if (next.currentAlgorithm === state.currentAlgorithm) return next;
			return {
				...next,
				timerState: 'IDLE',
				currentTimerValue: 0,
				...SMART_RESET,
			};
		}

		case 'SET_PENDING_SET':
			if (action.payload === null) return {...state, pendingSetCode: null};
			// Cold open of a set study link: the training screen shows a loading state until
			// START_SET_STUDY arrives (or the loader gives up and sends the user to the set page).
			return {
				...state,
				...CLEARED_STUDY,
				view: 'training',
				pendingSetCode: action.payload,
			};

		case 'SET_VIEW': {
			const view = action.payload;
			// The hub and the Trainers page sit above every trainer: no mode is open there.
			if (view === 'landing' || view === 'modes') {
				writeTrainerMode(null);
				return {
					...state,
					...CLEARED_STUDY,
					view,
					mode: null,
					selectedCategory: '',
					selectedSubsets: [],
					badAlg: [],
				};
			}
			if (view === 'training') return {...state, view};

			// Leaving the study screen ends the session (back from training clears the selection,
			// as it always did; a set study's cards never leak into the selector). Moving between
			// the selector and the set tabs keeps what the selector had checked.
			const endsStudy = state.view === 'training' || state.activeSet !== null || state.pendingSetCode !== null;
			if (!endsStudy) return {...state, view};
			return {...state, ...CLEARED_STUDY, view};
		}

		case 'SET_OPTIONS': {
			// Persisted by TrainerProvider's options effect (device copy + server), not here:
			// a reducer must stay free of side effects.
			const options = applyTrainerOptions(state.options, action.payload);
			// Any other setting leaves the round alone.
			const sameOrder = isDrillMode(state.mode) || ORDER_OPTION_KEYS.every((key) => options[key] === state.options[key]);
			if (sameOrder) return {...state, options};
			return {...state, options, ...rebuildRound(state, state.checkedAlgorithms, options)};
		}

		case 'RESET_TRAINING':
			return {
				...state,
				timerState: 'IDLE',
				currentTimerValue: 0,
			};

		case 'SWAP_ALGORITHM': {
			// The alternative picker swaps the CURRENT card's algorithm. Matched by card key so a
			// second case with the same text (other category, same set) keeps its own algorithm.
			const {oldAlg, newAlg} = action.payload;
			const cur = state.currentAlgorithm;
			const targetKey = cur && cur.algorithm === oldAlg ? checkedKey(cur) : null;
			const matches = (a: CheckedAlgorithm) =>
				targetKey !== null ? checkedKey(a) === targetKey && a.algorithm === oldAlg : a.algorithm === oldAlg;
			const swap = (a: CheckedAlgorithm) => (matches(a) ? {...a, algorithm: newAlg} : a);
			return {
				...state,
				currentAlgorithm: cur && matches(cur) ? {...cur, algorithm: newAlg} : cur,
				checkedAlgorithms: state.checkedAlgorithms.map(swap),
				algorithmQueue: state.algorithmQueue.map(swap),
				// The full row list too, or a mode switch would bring the old algorithm back.
				activeSet: state.activeSet ? {...state.activeSet, items: state.activeSet.items.map(swap)} : null,
				timerState: 'IDLE',
				currentTimerValue: 0,
				...SMART_RESET,
			};
		}

		case 'ADVANCE_ALGORITHM': {
			// A single card has no rounds: it comes again.
			if (state.algorithmQueue.length <= 1) return goTo(state, 0);
			if (state.queueIndex + 1 < state.algorithmQueue.length) return goTo(state, state.queueIndex + 1);
			return {
				...goTo(state, 0),
				...newRound(state.checkedAlgorithms, orderOptions(state), state.round + 1, state.currentAlgorithm),
			};
		}

		case 'PREVIOUS_ALGORITHM':
			// Nothing before the first case. Wrapping to the last one would end the round from there.
			return state.queueIndex === 0 ? state : goTo(state, state.queueIndex - 1);

		// Smart Cube Actions
		case 'SMART_CONNECTION':
			return {
				...state,
				...(action.payload.scanning !== undefined && {smartScanning: action.payload.scanning}),
				...(action.payload.connecting !== undefined && {smartConnecting: action.payload.connecting}),
				...(action.payload.connected !== undefined && {smartConnected: action.payload.connected}),
				...(action.payload.scanError !== undefined && {smartScanError: action.payload.scanError}),
				...(action.payload.battery !== undefined && {smartBattery: action.payload.battery}),
				...(action.payload.puzzle !== undefined && {smartPuzzle: action.payload.puzzle}),
			};

		case 'SMART_SET_PHASE':
			return {...state, smartPhase: action.payload};

		case 'SMART_CASE_SHOWN':
			return {...state, smartPhase: 'ready', timerStartedAt: action.payload};

		case 'SET_MATCHED_MOVE_COUNT':
			return {...state, matchedMoveCount: action.payload};

		case 'SET_TOTAL_EXPECTED_MOVES':
			return {...state, totalExpectedMoves: action.payload};

		case 'SET_BAD_ALG':
			return {...state, badAlg: action.payload};

		case 'SMART_DISCONNECT':
			return {
				...state,
				...SMART_DEFAULTS,
				// The attempt goes with the cube: the turns made meanwhile are not known, and the timer
				// on the screen now cannot stop a time it did not start.
				...(state.smartPhase === 'solving' && {timerState: 'IDLE' as const, currentTimerValue: 0}),
			};

		case 'SET_CAMERA_PAD':
			return {...state, showCameraPad: action.payload};

		default:
			return state;
	}
}
