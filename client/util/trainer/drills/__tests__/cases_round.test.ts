import {casesClocks, casesRound, newCasesRound, type CasesRound} from '../cases_round';
import {casesSummary} from '../summary';
import type {DrillCase, DrillTarget} from '../types';

type RoundEvent = Parameters<typeof casesRound>[1];

const caseOf = (name: string): DrillCase => ({category: 'OLL', subset: 'All', name, algorithm: 'R'});
const run = (round: CasesRound, ...events: RoundEvent[]) => events.reduce(casesRound, round);
const start = (target: DrillTarget = null) => run(newCasesRound(target), {type: 'shown', at: 1000});
const solved = (name: string, ms: number, clean = true): RoundEvent => ({type: 'solved', case: caseOf(name), ms, clean});
/** One case from the moment it is on the screen. */
const one = (name: string, at: number, look: number, ms: number): RoundEvent[] => [
	{type: 'shown', at},
	{type: 'started', at: at + look},
	solved(name, ms),
];
const none = {from: null, ms: null};

describe('the round of an endless practice', () => {
	it('counts the recognition from the second case on: the first waits for the member', () => {
		const round = run(start(), {type: 'started', at: 9000}, solved('OLL 1', 1500), ...one('OLL 2', 11_000, 600, 2000));
		expect(round.solves).toEqual([
			{index: 1, case: caseOf('OLL 1'), recognitionMs: null, executionMs: 1500, totalMs: 1500, clean: true},
			{index: 2, case: caseOf('OLL 2'), recognitionMs: 600, executionMs: 2000, totalMs: 2600, clean: true},
		]);
	});

	it('runs the time of what is done now, and leaves the last one until the next case is there', () => {
		expect(casesClocks(start())).toEqual({total: none, recognition: none, execution: none});
		const first = run(start(), {type: 'started', at: 2000});
		expect(casesClocks(first)).toEqual({total: {from: 2000, ms: null}, recognition: none, execution: {from: 2000, ms: null}});
		const done = run(first, solved('OLL 1', 900), ...one('OLL 2', 5000, 400, 1100));
		expect(casesClocks(done)).toEqual({
			total: {from: null, ms: 1500},
			recognition: {from: null, ms: 400},
			execution: {from: null, ms: 1100},
		});
		const looking = run(done, {type: 'shown', at: 7000});
		expect(casesClocks(looking)).toEqual({total: {from: 7000, ms: null}, recognition: {from: 7000, ms: null}, execution: none});
		expect(casesClocks(run(looking, {type: 'started', at: 7300}))).toEqual({
			total: {from: 7000, ms: null},
			recognition: {from: null, ms: 300},
			execution: {from: 7300, ms: null},
		});
	});

	it('does not count the recognition after a pause or a case that is begun again', () => {
		const second = run(start(), {type: 'started', at: 2000}, solved('OLL 1', 900), {type: 'shown', at: 3000});
		const paused = run(second, {type: 'pause'});
		expect(casesClocks(paused)).toEqual({total: {from: null, ms: 900}, recognition: none, execution: none});
		expect(run(paused, {type: 'started', at: 60_000}, solved('OLL 2', 800)).solves[1]).toMatchObject({recognitionMs: null, totalMs: 800});
		const again = run(second, {type: 'started', at: 3500}, {type: 'shown', at: 9000});
		expect(casesClocks(again).total).toEqual({from: null, ms: 900});
		// The window opened before the next case was there.
		const early = run(start(), {type: 'started', at: 2000}, solved('OLL 1', 900), {type: 'pause'}, {type: 'shown', at: 3000});
		expect(early.shownAt).toBeNull();
	});

	it('a turn that came before the case has no recognition, not a negative one', () => {
		const round = run(start(), ...one('OLL 1', 2000, 0, 900), {type: 'shown', at: 3000}, {type: 'started', at: 2900}, solved('OLL 2', 700));
		expect(round.solves[1]).toMatchObject({recognitionMs: 0, totalMs: 700});
	});

	it('ends with its target or when asked, and is not touched after that', () => {
		const ten = Array.from({length: 10}, (_, i) => one(`OLL ${i}`, 2000 * (i + 1), 100, 500)).flat();
		const round = run(start(10), ...ten);
		expect(round).toMatchObject({over: true, target: 10});
		expect(run(round, {type: 'target', target: 25}, {type: 'shown', at: 90_000}, ...one('OLL 1', 91_000, 1, 1))).toBe(round);
		expect(run(start(), ...ten, {type: 'finish'}).over).toBe(true);
		expect(run(round, {type: 'restart', target: 25})).toEqual(newCasesRound(25));
	});

	it('takes another target at once, and is over when that many are done', () => {
		const twelve = Array.from({length: 12}, (_, i) => one(`OLL ${i}`, 2000 * (i + 1), 100, 500)).flat();
		const round = run(start(25), ...twelve, {type: 'shown', at: 50_000}, {type: 'started', at: 50_100});
		const more = run(round, {type: 'target', target: 50});
		expect(more).toEqual({...round, target: 50});
		expect(run(round, {type: 'target', target: 10})).toMatchObject({over: true, target: 10});
	});
});

it('the summary of an endless practice', () => {
	const {solves} = run(
		start(),
		{type: 'started', at: 1500},
		solved('OLL 1', 3000),
		...one('OLL 2', 5000, 1000, 2000),
		...one('OLL 1', 9000, 600, 1000),
		{type: 'shown', at: 12_000},
		{type: 'started', at: 12_200},
		solved('OLL 3', 1800, false)
	);
	const sum = casesSummary(solves);
	expect(sum).toMatchObject({
		count: 4,
		clean: 3,
		worstMs: 3000,
		recognition: {mean: 600, best: 200},
		execution: {mean: 1950, best: 1000},
		total: {mean: 2400, best: 1600},
	});
	expect(sum.slowest.map(({case: slow, ms}) => [slow.name, ms])).toEqual([['OLL 2', 3000], ['OLL 1', 2300], ['OLL 3', 2000]]);
	expect(casesSummary([])).toMatchObject({count: 0, worstMs: null, total: {mean: null, best: null}, slowest: []});
});
