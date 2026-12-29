/** Trainer reducer: the round, the place in it, its ticks, and the order of the cards. */
const stats = {times: {} as Record<string, any[]>, fails: {} as Record<string, number>};
jest.mock('../hooks/useAlgorithmData', () => {
	const real = jest.requireActual('../hooks/useAlgorithmData');
	const last = (id: string) => stats.times[id] || [];
	return {
		getEffectiveTime: real.getEffectiveTime,
		getLastTimes: last,
		averageOfFive: (id: string) => real.rollingAo5(last(id), last(id).length - 1),
		getFailCount: (id: string) => stats.fails[id] || 0,
	};
});

import {buildQueue, createTrainerState, trainerReducer} from '../trainer_reducer';
import {DEFAULT_TRAINER_OPTIONS} from '../../../util/trainer/trainer_options_sync';
import {algToId} from '../../../util/trainer/algorithm_engine';
import {checkedKey, filterForMode} from '../../../util/trainer/set_queue';
import type {CheckedAlgorithm, TrainerAction, TrainerOptions, TrainerSessionState} from '../types';

const card = (n: number, category = 'OLL'): CheckedAlgorithm => ({
	name: String(n),
	category,
	algorithm: 'R U' + ' F'.repeat(n),
	bestTime: null,
	subset: '',
});
const CARDS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => card(n));

const ORDERED = {randomOrder: false, prioritizeSlow: false, prioritizeFailed: false};
const RANDOM = {...ORDERED, randomOrder: true};
const SLOW = {...ORDERED, prioritizeSlow: true};
const FAILED = {...ORDERED, prioritizeFailed: true};

function run(state: TrainerSessionState, ...actions: TrainerAction[]): TrainerSessionState {
	return actions.reduce(trainerReducer, state);
}
function study(options: Partial<TrainerOptions>, cards = CARDS): TrainerSessionState {
	const state = createTrainerState({...DEFAULT_TRAINER_OPTIONS, ...options}, {mode: 'standard', view: 'selection'});
	return run(state, {type: 'SET_CHECKED_ALGORITHMS', payload: cards}, {type: 'SET_VIEW', payload: 'training'});
}
/** What both timers send when a solve ends, before the next case. */
const stop = (time: number): TrainerAction[] => [
	{type: 'START_TIMER', payload: 1},
	{type: 'SET_TIMER_VALUE', payload: time},
	{type: 'SET_TIMER_STATE', payload: 'STOPPED'},
];
const NEXT: TrainerAction = {type: 'ADVANCE_ALGORITHM'};
const BACK: TrainerAction = {type: 'PREVIOUS_ALGORITHM'};
const solve = (state: TrainerSessionState, times = 1) => {
	for (let i = 0; i < times; i++) state = run(state, ...stop(1000), NEXT);
	return state;
};
const names = (cards: CheckedAlgorithm[]) => cards.map((c) => c.name).join('');
const place = (s: TrainerSessionState) => [s.currentAlgorithm?.name, s.queueIndex, s.round];
const ticks = (s: TrainerSessionState) => names(s.algorithmQueue.filter((c) => checkedKey(c) in s.roundSolved));

beforeEach(() => {
	stats.times = {};
	stats.fails = {};
});

describe('the round', () => {
	it('starts over after the last case: place, ticks and times cleared, round up', () => {
		const last = solve(study(ORDERED), 7);
		expect([place(last), ticks(last)]).toEqual([['8', 7, 1], '1234567']);
		const next = solve(last);
		expect([place(next), ticks(next)]).toEqual([['1', 0, 2], '']);
	});

	it('a skipped case stays without a tick and comes back only in the next round', () => {
		const s = solve(run(solve(study(ORDERED), 2), NEXT), 5);
		expect([place(s), ticks(s)]).toEqual([['1', 0, 2], '']);
		const before = solve(run(solve(study(ORDERED), 2), NEXT), 4);
		expect(ticks(before)).toBe('124567');
	});

	it('the back arrow lowers the place; solving again replaces the time and adds no tick', () => {
		const s = run(solve(study(ORDERED), 5), BACK);
		expect([place(s), ticks(s)]).toEqual([['5', 4, 1], '12345']);
		const again = run(s, ...stop(2500));
		expect(ticks(again)).toBe('12345');
		expect(again.roundSolved[checkedKey(CARDS[4])]).toBe(2500);
	});

	it('the back arrow does nothing on the first case', () => {
		const first = study(ORDERED);
		expect(run(first, BACK)).toBe(first);
		const second = solve(first, 8);
		expect(run(second, BACK)).toBe(second);
	});

	it('a retry is no solve', () => {
		const s = run(study(ORDERED), {type: 'START_TIMER', payload: 1}, {type: 'SET_TIMER_STATE', payload: 'IDLE'});
		expect([place(s), ticks(s)]).toEqual([['1', 0, 1], '']);
	});

	it('a cube that disconnects in a solve leaves the case unsolved, at the same place', () => {
		const s = run(solve(study(ORDERED), 2), {type: 'START_TIMER', payload: 1}, {type: 'SMART_DISCONNECT'});
		expect([place(s), ticks(s)]).toEqual([['3', 2, 1], '12']);
		expect([place(solve(s)), ticks(solve(s))]).toEqual([['4', 3, 1], '123']);
	});

	it('a single case comes again in the same round, as a new card object', () => {
		const s = study(ORDERED, [CARDS[0]]);
		const next = solve(s);
		expect(place(next)).toEqual(['1', 0, 1]);
		expect(next.currentAlgorithm).not.toBe(s.currentAlgorithm);
	});

	it('never opens with the case the last round closed with', () => {
		CARDS.forEach((c, i) => (stats.times[algToId(c.algorithm)] = [{t: 1000 + i * 100}]));
		for (const options of [RANDOM, SLOW]) {
			for (let k = 0; k < 200; k++) {
				const last = solve(study(options), 7);
				// The slow order would put the case just solved first again.
				stats.times[algToId(last.currentAlgorithm!.algorithm)] = [{t: 9000 + k}];
				const next = solve(last);
				expect(next.currentAlgorithm!.name).not.toBe(last.currentAlgorithm!.name);
				expect(new Set(names(next.algorithmQueue)).size).toBe(8);
			}
		}
	});

	it('swapping the algorithm keeps the place and the ticks', () => {
		const s = run(solve(study(ORDERED), 3), BACK, {
			type: 'SWAP_ALGORITHM',
			payload: {oldAlg: CARDS[2].algorithm, newAlg: "R U R'"},
		});
		expect([place(s), ticks(s), s.currentAlgorithm!.algorithm]).toEqual([['3', 2, 1], '123', "R U R'"]);
	});

	it('counts the solves of the session across rounds, and only the followed ones as clean', () => {
		const run4 = [
			...stop(1000), NEXT,
			{type: 'START_TIMER', payload: 1}, {type: 'SET_TIMER_VALUE', payload: 2000}, {type: 'SET_TIMER_STATE', payload: 'STOPPED', clean: true}, NEXT,
			{type: 'START_TIMER', payload: 1}, {type: 'SET_TIMER_VALUE', payload: 3000}, {type: 'SET_TIMER_STATE', payload: 'STOPPED', clean: false}, NEXT,
			// A start that never became a solve, and a stop with nothing running.
			{type: 'START_TIMER', payload: 1}, {type: 'SET_TIMER_STATE', payload: 'IDLE'}, {type: 'SET_TIMER_STATE', payload: 'STOPPED'},
		] as TrainerAction[];
		const s = run(study(ORDERED), ...run4);
		expect(s.session).toEqual({solves: 3, time: 6000, followed: 2, clean: 1});
		expect(solve(s, 8).session.solves).toBe(11);
		expect(run(s, {type: 'SET_VIEW', payload: 'selection'}).session.solves).toBe(0);
	});

	it('leaving the study clears the round', () => {
		const s = run(solve(study(ORDERED), 9), {type: 'SET_VIEW', payload: 'selection'});
		expect([s.round, s.queueIndex, s.roundSolved]).toEqual([1, 0, {}]);
	});
});

describe('settings during a study', () => {
	it('a setting that does not order the cards leaves the round alone', () => {
		const s = solve(study(RANDOM), 3);
		const after = run(s, {type: 'SET_OPTIONS', payload: {wakeLockEnabled: false}});
		expect(after.algorithmQueue).toBe(s.algorithmQueue);
		expect(after.currentAlgorithm).toBe(s.currentAlgorithm);
	});

	it('an order setting moves only the cards still to come', () => {
		stats.fails[algToId(CARDS[7].algorithm)] = 2;
		const s = run(solve(study(ORDERED), 3), {type: 'SET_OPTIONS', payload: {prioritizeFailed: true}});
		expect(names(s.algorithmQueue)).toBe('12348567');
		expect([place(s), ticks(s)]).toEqual([['4', 3, 1], '123']);
	});

	it('after going back, the solved cards ahead keep their places too', () => {
		stats.fails[algToId(CARDS[7].algorithm)] = 2;
		const s = run(solve(study(ORDERED), 5), BACK, BACK, BACK, {type: 'SET_OPTIONS', payload: {prioritizeFailed: true}});
		expect(names(s.algorithmQueue)).toBe('12345867');
		expect(place(s)).toEqual(['3', 2, 1]);
	});

	it('back to the given order from random: the rest follows it', () => {
		const s = solve(study(RANDOM), 3);
		const after = run(s, {type: 'SET_OPTIONS', payload: {randomOrder: false}});
		const rest = names(after.algorithmQueue.slice(4));
		expect(names(after.algorithmQueue.slice(0, 4))).toBe(names(s.algorithmQueue.slice(0, 4)));
		expect(rest).toBe([...rest].sort().join(''));
	});

	it('on the category page the whole order is made again', () => {
		const picked = run(study(RANDOM), {type: 'SET_VIEW', payload: 'selection'});
		const s = run(picked, ...CARDS.map((payload) => ({type: 'ADD_CHECKED_ALGORITHM', payload}) as TrainerAction), {
			type: 'SET_OPTIONS',
			payload: {randomOrder: false},
		});
		expect([names(s.algorithmQueue), s.currentAlgorithm!.name, s.queueIndex]).toEqual(['12345678', '1', 0]);
	});

	it('cards ticked one by one start from the top of the order', () => {
		for (let k = 0; k < 50; k++) {
			const empty = run(study(RANDOM), {type: 'SET_VIEW', payload: 'selection'});
			const s = run(empty, ...CARDS.map((payload) => ({type: 'ADD_CHECKED_ALGORITHM', payload}) as TrainerAction));
			expect(s.currentAlgorithm!.name).toBe(s.algorithmQueue[0].name);
		}
	});

	it('random and the priorities turn each other off', () => {
		const slow = run(study(RANDOM), {type: 'SET_OPTIONS', payload: {prioritizeSlow: true}});
		expect(slow.options).toMatchObject(SLOW);
		const both = run(slow, {type: 'SET_OPTIONS', payload: {prioritizeFailed: true}});
		expect(both.options).toMatchObject({...SLOW, prioritizeFailed: true});
		expect(run(both, {type: 'SET_OPTIONS', payload: {randomOrder: true}}).options).toMatchObject(RANDOM);
	});
});

describe('the order', () => {
	const order = (options: Partial<TrainerOptions>, cards: CheckedAlgorithm[]) =>
		names(buildQueue(cards, {...DEFAULT_TRAINER_OPTIONS, ...options}));
	const times = (n: number, ...ts: (number | 'DNF')[]) =>
		(stats.times[algToId(CARDS[n - 1].algorithm)] = ts.map((t) => (t === 'DNF' ? {t: 1, dnf: true} : {t})));

	it('slow goes by Ao5, not by the best time', () => {
		times(1, 500, 5000, 5000, 5000, 5000);
		times(2, 2000, 2000, 2000, 2000, 2000);
		expect(order(SLOW, [CARDS[1], CARDS[0]])).toBe('12');
	});

	it('under five solves or with a DNF the valid times are averaged; no time at all comes first', () => {
		times(1, 3000, 3000);
		times(2, 4000, 4000, 4000, 4000, 'DNF');
		times(3, 'DNF');
		times(4, 3500, 3500, 3500, 3500, 3500);
		expect(order(SLOW, CARDS.slice(0, 5))).toBe('35241');
	});

	it('failed decides, slow breaks its ties', () => {
		times(1, 1000);
		times(2, 2000);
		times(3, 3000);
		stats.fails[algToId(CARDS[0].algorithm)] = 1;
		expect(order({...SLOW, prioritizeFailed: true}, CARDS.slice(0, 3))).toBe('132');
		expect(order(FAILED, CARDS.slice(0, 3))).toBe('123');
	});
});

describe('a set study', () => {
	const ROWS = [card(1), card(2, '2x2 CLL'), card(3), card(4, '2x2 CLL'), card(5), card(6)];
	const SET = {id: 's', code: 'AbCdEfGhIj', name: 'Set', owner_name: 'o', is_owner: true};
	const start = () => run(study(ORDERED), {type: 'START_SET_STUDY', payload: {set: SET, items: ROWS}});
	const rows = (mode: 'smart' | 'standard'): TrainerAction => ({type: 'SET_STUDY_ROWS', payload: filterForMode(ROWS, mode)});

	it('Smart Cube mode and back keeps the current card and every tick', () => {
		const s = solve(start(), 4);
		const smart = run(s, rows('smart'));
		expect([names(smart.algorithmQueue), place(smart), ticks(smart)]).toEqual(['1356', ['5', 2, 1], '13']);
		const back = run(solve(smart), rows('standard'));
		expect([names(back.algorithmQueue), place(back), ticks(back)]).toEqual(['241356', ['6', 5, 1], '24135']);
	});

	it('when the current card drops out, the first unsolved one follows', () => {
		const smart = run(solve(start(), 3), rows('smart'));
		expect([place(smart), ticks(smart)]).toEqual([['5', 2, 1], '13']);
	});
});

describe('START_STUDY', () => {
	const mixed = [card(1), card(2, 'PLL'), card(3, 'F2L')];
	const key = checkedKey;

	it('opens the training view with cards of several categories', () => {
		const s = run(solve(study(ORDERED), 3), {type: 'START_STUDY', payload: {items: mixed, category: ''}});
		expect([s.view, s.selectedCategory, s.mode, names(s.algorithmQueue)]).toEqual(['training', '', 'standard', '123']);
		expect([place(s), ticks(s)]).toEqual([['1', 0, 1], '']);
	});

	const resume = (order: CheckedAlgorithm[], index: number, solved: CheckedAlgorithm[], items = CARDS) =>
		run(study(ORDERED), {
			type: 'START_STUDY',
			payload: {
				items,
				category: 'OLL',
				resume: {order: order.map(key), index, solved: Object.fromEntries(solved.map((c) => [key(c), 900])), round: 2},
			},
		});

	it('goes on with the saved order, place, ticks and round', () => {
		const s = resume([...CARDS].reverse(), 3, [CARDS[7], CARDS[5]]);
		expect([names(s.algorithmQueue), place(s), ticks(s)]).toEqual(['87654321', ['5', 3, 2], '86']);
		expect(s.selectedCategory).toBe('OLL');
	});

	it('skips a case that is gone and takes the next one', () => {
		const s = resume(CARDS, 3, CARDS.slice(0, 3), CARDS.filter((c) => c.name !== '4' && c.name !== '1'));
		expect([names(s.algorithmQueue), place(s), ticks(s)]).toEqual(['235678', ['5', 2, 2], '23']);
	});

	it('left right after a solve: the next case, not the solved one', () => {
		expect(place(resume(CARDS, 2, CARDS.slice(0, 3)))).toEqual(['4', 3, 2]);
	});

	it('with nothing left to solve the next round begins', () => {
		expect(place(resume(CARDS, 7, CARDS))).toEqual(['1', 0, 3]);
	});
});

describe('a practice without a stop', () => {
	const practice = (options: Partial<TrainerOptions>) =>
		run(
			createTrainerState({...DEFAULT_TRAINER_OPTIONS, ...options}, {mode: 'standard', view: 'landing'}),
			{type: 'SET_MODE', payload: 'endless-oll'},
			{type: 'SET_CHECKED_ALGORITHMS', payload: CARDS}
		);
	const inOrder = names(CARDS);

	it('brings its cases at random, whatever the study settings say', () => {
		stats.times = Object.fromEntries(CARDS.map((c, i) => [algToId(c.algorithm), [{t: 9000 - i * 1000}]]));
		stats.fails = Object.fromEntries(CARDS.map((c, i) => [algToId(c.algorithm), 8 - i]));
		for (const options of [ORDERED, SLOW, FAILED]) {
			const deals = [1, 2, 3].map(() => names(practice(options).algorithmQueue));
			expect(deals.some((deal) => deal !== inOrder)).toBe(true);
			deals.forEach((deal) => expect([...deal].sort().join('')).toBe(inOrder));
		}
	});

	it('goes on at random after the last case, never with the same one again', () => {
		for (let i = 0; i < 20; i++) {
			const last = solve(practice(ORDERED), 7);
			const next = solve(last);
			expect([next.round, next.queueIndex]).toEqual([2, 0]);
			expect(next.currentAlgorithm!.name).not.toBe(last.currentAlgorithm!.name);
		}
	});

	it('stays as it is when a setting changes the order of studies', () => {
		const s = solve(practice(RANDOM), 3);
		for (const options of [ORDERED, SLOW, FAILED]) {
			const after = run(s, {type: 'SET_OPTIONS', payload: options});
			expect(after.algorithmQueue).toBe(s.algorithmQueue);
			expect(place(after)).toEqual(place(s));
		}
	});

	it('takes its cards away when another trainer or the menu opens', () => {
		const s = solve(practice(RANDOM), 3);
		for (const leave of [
			{type: 'SET_MODE', payload: 'smart'},
			{type: 'SET_MODE', payload: 'endless-pll'},
			{type: 'SET_VIEW', payload: 'landing'},
		] as TrainerAction[]) {
			const after = run(s, leave);
			expect([after.checkedAlgorithms, after.algorithmQueue, after.currentAlgorithm]).toEqual([[], [], null]);
		}
	});
});
