jest.mock('../../../components/trainer/hooks/useAlgorithmData', () => ({}));

import {createTrainerState, trainerReducer} from '../../../components/trainer/trainer_reducer';
import type {CheckedAlgorithm, TrainerAction, TrainerSessionState} from '../../../components/trainer/types';
import {isRoundDone, readLastStudy, startStudyPayload, studyRecord, writeLastStudy, type LastStudy} from '../last_study';
import {checkedKey} from '../set_queue';
import {DEFAULT_TRAINER_OPTIONS} from '../trainer_options_sync';

const data = new Map<string, string>();
const store = {
	getItem: (key: string) => data.get(key) ?? null,
	setItem: (key: string, value: string) => void data.set(key, value),
};
beforeEach(() => data.clear());

const CARDS: CheckedAlgorithm[] = [1, 2, 3, 4].map((n) => ({
	name: String(n),
	category: 'OLL',
	algorithm: 'R U' + ' F'.repeat(n),
	bestTime: null,
	subset: '',
}));
const keys = CARDS.map(checkedKey);
const cardOf = (key: string) => CARDS.find((c) => checkedKey(c) === key);
const all = () => true;

const run = (state: TrainerSessionState, ...actions: TrainerAction[]) => actions.reduce(trainerReducer, state);
const SOLVE: TrainerAction[] = [
	{type: 'START_TIMER', payload: 1},
	{type: 'SET_TIMER_VALUE', payload: 1500},
	{type: 'SET_TIMER_STATE', payload: 'STOPPED'},
	{type: 'ADVANCE_ALGORITHM'},
];
const fresh = () => createTrainerState({...DEFAULT_TRAINER_OPTIONS, randomOrder: false}, {mode: 'standard', view: 'selection'});
const study = (solves: number) =>
	run(
		fresh(),
		{type: 'SET_CATEGORY', payload: 'OLL'},
		{type: 'SET_CHECKED_ALGORITHMS', payload: CARDS},
		{type: 'SET_VIEW', payload: 'training'},
		...Array(solves).fill(SOLVE).flat()
	);
const saved = (solves: number): LastStudy => {
	writeLastStudy(store, 'u1', studyRecord(study(solves), 77)!);
	return readLastStudy(store, 'u1', all)!;
};

describe('the last study', () => {
	it('a half round comes back as it was', () => {
		const record = saved(2);
		expect(record).toMatchObject({set: null, category: 'OLL', items: keys, at: 77});
		expect(isRoundDone(record.round)).toBe(false);
		const s = run(fresh(), {type: 'START_STUDY', payload: startStudyPayload(record, cardOf)});
		const before = study(2);
		for (const field of ['view', 'selectedCategory', 'algorithmQueue', 'currentAlgorithm', 'queueIndex', 'round', 'roundSolved'] as const) {
			expect(s[field]).toEqual(before[field]);
		}
	});

	it('a finished round is offered again from the start', () => {
		const record = saved(4);
		expect(isRoundDone(record.round)).toBe(true);
		expect(startStudyPayload(record, cardOf).resume).toBeUndefined();
		// One solve into the second round it is a half round again.
		expect(isRoundDone(saved(5).round)).toBe(false);
	});

	it('leaving right after the last solve counts as finished', () => {
		const s = run(study(3), ...SOLVE.slice(0, 3));
		expect(isRoundDone(studyRecord(s, 1)!.round)).toBe(true);
	});

	it('a study left without a solve writes nothing', () => {
		expect(studyRecord(study(0), 1)).toBeNull();
		expect(studyRecord(run(study(0), {type: 'ADVANCE_ALGORITHM'}), 1)).toBeNull();
		expect(studyRecord(run(study(2), {type: 'SET_VIEW', payload: 'selection'}), 1)).toBeNull();
	});

	it('a set study keeps the set and all its rows', () => {
		const cll = {...CARDS[1], name: 'c', category: '2x2 CLL'};
		const set = {id: 's', code: 'AbCdEfGhIj', name: 'Set', owner_name: 'o', is_owner: true};
		const s = run(
			{...fresh(), mode: 'smart'},
			{type: 'START_SET_STUDY', payload: {set, items: [CARDS[0], cll, CARDS[2]]}},
			...SOLVE
		);
		writeLastStudy(store, null, studyRecord(s, 1)!);
		// A set's rows are not looked up in the library.
		const record = readLastStudy(store, null, () => false)!;
		expect(record.set).toEqual({code: 'AbCdEfGhIj', name: 'Set'});
		expect(record.items).toEqual([keys[0], '2x2 CLL::c', keys[2]]);
		expect(record.round.order).toEqual([keys[0], keys[2]]);
	});

	it('leaves out a case the library lost, and moves the place with it', () => {
		writeLastStudy(store, 'u1', studyRecord(study(2), 1)!);
		const at = (lost: string) => readLastStudy(store, 'u1', (key) => key !== lost)!.round;
		expect(at(keys[0])).toMatchObject({order: keys.slice(1), index: 1, solved: {[keys[1]]: 1500}});
		expect(at(keys[2])).toMatchObject({order: [keys[0], keys[1], keys[3]], index: 2});
		expect(readLastStudy(store, 'u1', () => false)).toBeNull();
	});

	it('is kept per account', () => {
		saved(1);
		expect(readLastStudy(store, 'u2', all)).toBeNull();
		expect(readLastStudy(store, null, all)).toBeNull();
	});

	it('an unreadable record counts as none', () => {
		const good = saved(2);
		const bad = [
			'{not json',
			'[]',
			'{}',
			JSON.stringify({...good, items: 'x'}),
			JSON.stringify({...good, round: {...good.round, index: 9}}),
			JSON.stringify({...good, round: {...good.round, solved: {a: 'x'}}}),
		];
		for (const raw of bad) {
			data.set('trainer_lastStudy:u1', raw);
			expect([raw, readLastStudy(store, 'u1', all)]).toEqual([raw, null]);
		}
	});

	it('works without storage', () => {
		const off = {
			getItem: () => { throw new Error('off'); },
			setItem: () => { throw new Error('off'); },
		};
		expect(() => writeLastStudy(off, 'u1', studyRecord(study(1), 1)!)).not.toThrow();
		expect(readLastStudy(off, 'u1', all)).toBeNull();
	});
});
