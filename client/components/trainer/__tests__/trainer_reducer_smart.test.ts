/**
 * Trainer reducer: the switch goes to Smart Cube by itself for someone whose cube is connected, and
 * the screen and the timer follow the switch (study_mode.ts).
 */
jest.mock('../hooks/useAlgorithmData', () => ({
	getBestTime: () => null,
	getFailCount: () => 0,
}));

import {createTrainerState, trainerReducer} from '../trainer_reducer';
import {DEFAULT_TRAINER_OPTIONS} from '../../../util/trainer/trainer_options_sync';
import {followsSmartCube, shownStudyMode} from '../../../util/trainer/study_mode';
import type {CheckedAlgorithm, TrainerAction, TrainerSessionState} from '../types';

const card = (category: string, name: string): CheckedAlgorithm => ({
	category,
	name,
	subset: '',
	algorithm: `R U R' U' ${name}`,
	bestTime: null,
});
const SET = {id: 'set-1', code: 'AbCdEfGhIj', name: 'Set', owner_name: 'owner', is_owner: true};

const OLL: TrainerAction = {type: 'SET_CHECKED_ALGORITHMS', payload: [card('OLL', 'a'), card('OLL', 'b')]};
const CLL: TrainerAction = {type: 'SET_CHECKED_ALGORITHMS', payload: [card('2x2 CLL', 'a')]};
const TRAIN: TrainerAction = {type: 'SET_VIEW', payload: 'training'};
const LIST: TrainerAction = {type: 'SET_VIEW', payload: 'catalog'};
const CONNECT: TrainerAction = {type: 'SMART_CONNECTION', payload: {connected: true, puzzle: '333'}};
const CONNECT_2X2: TrainerAction = {type: 'SMART_CONNECTION', payload: {connected: true, puzzle: '222'}};
const LOST: TrainerAction = {type: 'SMART_DISCONNECT'};
const pick = (payload: 'standard' | 'smart'): TrainerAction => ({type: 'SET_STUDY_MODE', payload});
const setOf = (...items: CheckedAlgorithm[]): TrainerAction => ({type: 'START_SET_STUDY', payload: {set: SET, items}});

const run = (state: TrainerSessionState, ...actions: TrainerAction[]) => actions.reduce(trainerReducer, state);
const start = (...actions: TrainerAction[]) =>
	run(createTrainerState(DEFAULT_TRAINER_OPTIONS, {mode: 'standard', view: 'selection'}), ...actions);
const at = (state: TrainerSessionState) => [shownStudyMode(state), followsSmartCube(state) ? 'cube' : 'normal'].join(', ');

describe('the switch goes to Smart Cube by itself', () => {
	it('a 3x3 study opened with a cube connected', () => {
		expect(at(start(CONNECT, OLL))).toBe('standard, normal');
		expect(at(start(CONNECT, OLL, TRAIN))).toBe('smart, cube');
		expect(at(start(CONNECT, setOf(card('F2L', 'a'), card('CMLL', 'b'))))).toBe('smart, cube');
	});

	it('a cube connected during a 3x3 study', () => {
		expect(at(start(OLL, TRAIN))).toBe('standard, normal');
		expect(at(start(OLL, TRAIN, CONNECT))).toBe('smart, cube');
	});

	it('not under a running timer: once it has stopped', () => {
		const running = start(OLL, TRAIN, {type: 'START_TIMER', payload: 1}, CONNECT);
		expect(at(running)).toBe('standard, normal');
		expect(at(run(running, {type: 'SET_TIMER_STATE', payload: 'STOPPED'}))).toBe('smart, cube');
	});

	it('Standard picked by hand stays, for the next studies too, until a cube is connected again', () => {
		const picked = start(CONNECT, OLL, TRAIN, pick('standard'));
		expect(at(picked)).toBe('standard, normal');
		expect(at(run(picked, {type: 'ADVANCE_ALGORITHM'}, {type: 'SMART_CONNECTION', payload: {battery: 50}}))).toBe(
			'standard, normal'
		);
		expect(at(run(picked, LIST, OLL, TRAIN))).toBe('standard, normal');
		expect(at(run(picked, LOST))).toBe('standard, normal');
		expect(at(run(picked, LOST, CONNECT))).toBe('smart, cube');
	});

	it('or until the trainer is entered again', () => {
		const picked = start(CONNECT, OLL, TRAIN, pick('standard'));
		const again = run(picked, {type: 'SET_VIEW', payload: 'landing'}, {type: 'SET_MODE', payload: 'standard'}, OLL, TRAIN);
		expect(at(again)).toBe('smart, cube');
	});

	it('Standard picked while the cube is away: it goes again when the cube is back', () => {
		const away = start(CONNECT, OLL, TRAIN, LOST);
		expect(at(away)).toBe('smart, normal');
		expect(at(run(away, pick('standard')))).toBe('standard, normal');
		expect(at(run(away, pick('standard'), CONNECT))).toBe('smart, cube');
	});

	it('not for a set with cases the cube cannot turn: every one of them stays in the queue', () => {
		const mixed = start(CONNECT, setOf(card('PLL', 'a'), card('2x2 CLL', 'b')));
		expect(at(mixed)).toBe('standard, normal');
		expect(mixed.algorithmQueue).toHaveLength(2);
		// TrainerProvider then leaves only the rows the mode can run.
		const smart = run(mixed, pick('smart'), {type: 'SET_STUDY_ROWS', payload: [card('PLL', 'a')]});
		expect(at(smart)).toBe('smart, cube');
	});

	it('not for another puzzle, a 2x2 cube, or an empty study', () => {
		expect(at(start(CONNECT, CLL, TRAIN))).toBe('standard, normal');
		expect(at(start(CONNECT_2X2, OLL, TRAIN))).toBe('standard, normal');
		expect(at(start(CONNECT, TRAIN))).toBe('standard, normal');
	});

	it("the member's own pick is not touched: mode, lastMode, and the whole list after the study", () => {
		const study = start(CONNECT, OLL, TRAIN);
		expect(study).toMatchObject({mode: 'standard', options: {lastMode: 'standard'}});
		expect(at(run(study, LIST))).toBe('standard, normal');
		const own = run(study, pick('standard'), pick('smart'));
		expect(own).toMatchObject({mode: 'smart', options: {lastMode: 'smart'}});
		expect(at(run(own, LIST))).toBe('smart, normal');
	});

	it('leaves the other trainers alone', () => {
		const other = createTrainerState(DEFAULT_TRAINER_OPTIONS, {mode: 'recognition', view: 'training'});
		expect(run(other, OLL, CONNECT).smartAuto).toBe(false);
	});
});

describe('Smart Cube picked by hand', () => {
	it('the normal screen while no cube is connected, the cube screen with one', () => {
		const study = start(pick('smart'), OLL, TRAIN);
		expect(at(study)).toBe('smart, normal');
		expect(at(run(study, CONNECT))).toBe('smart, cube');
		expect(at(run(study, CONNECT_2X2))).toBe('smart, normal');
		expect(at(run(study, CONNECT, LOST))).toBe('smart, normal');
	});
});

describe('the cube is lost', () => {
	const training = createTrainerState(DEFAULT_TRAINER_OPTIONS, {mode: 'smart', view: 'training'});
	const connected = run(training, {type: 'SMART_CONNECTION', payload: {connected: true, puzzle: '333'}});

	it('in the middle of a solve: the attempt goes with it', () => {
		const solving = run(connected, {type: 'SMART_SET_PHASE', payload: 'solving'}, {type: 'START_TIMER', payload: 1000});
		expect(solving.timerState).toBe('RUNNING');
		expect(run(solving, LOST)).toMatchObject({timerState: 'IDLE', currentTimerValue: 0, smartPhase: 'idle'});
	});

	it('after the solve: its time stays', () => {
		const solved = run(
			connected,
			{type: 'SMART_SET_PHASE', payload: 'solving'},
			{type: 'START_TIMER', payload: 1000},
			{type: 'SET_TIMER_VALUE', payload: 1234},
			{type: 'SET_TIMER_STATE', payload: 'STOPPED'},
			{type: 'SMART_SET_PHASE', payload: 'completed'},
			LOST
		);
		expect(solved).toMatchObject({timerState: 'STOPPED', currentTimerValue: 1234});
	});

	it('while the member times by hand: their time runs on', () => {
		const byHand = run(connected, {type: 'START_TIMER', payload: 1000}, LOST);
		expect(byHand).toMatchObject({timerState: 'RUNNING', timerStartedAt: 1000});
	});
});
