import {attackClock, attackOver, attackResult, attackRound, newAttack, type AttackRound} from '../attack_round';
import type {DrillCase} from '../types';

type AttackEvent = Parameters<typeof attackRound>[1];

const caseOf = (name: string): DrillCase => ({category: 'PLL', subset: 'All', name, algorithm: 'R'});
const run = (round: AttackRound, ...events: AttackEvent[]) => events.reduce(attackRound, round);
const shown = (at: number): AttackEvent => ({type: 'shown', at});
const started = (at: number): AttackEvent => ({type: 'started', at});
const solved = (name: string, ms: number): AttackEvent => ({type: 'solved', case: caseOf(name), ms, clean: true});
const pass = (name: string, at: number): AttackEvent => ({type: 'pass', case: caseOf(name), at});
/** Looked at for 200 ms, then solved in `ms`. */
const one = (name: string, at: number, ms: number) => [shown(at), started(at + 200), solved(name, ms)];

describe('one attempt at every case', () => {
	it('has one time, from the first turn to the last, the looking in between included', () => {
		const waiting = run(newAttack(3), shown(1000));
		expect(attackClock(waiting)).toEqual({from: null, ms: null});
		const first = run(waiting, started(5000));
		expect(attackClock(first)).toEqual({from: 5000, ms: null});
		const second = run(first, solved('H', 2000), ...one('Z', 7150, 1500));
		expect(attackClock(second)).toEqual({from: 5000, ms: null});
		expect(attackOver(second)).toBe(false);
		const over = run(second, ...one('T', 9000, 1004));
		expect(attackOver(over)).toBe(true);
		// 5000 to 10204, to the hundredth.
		expect(attackClock(over)).toEqual({from: null, ms: 5200});
		expect(over.cases.map(({case: {name}, ms}) => [name, ms])).toEqual([
			['H', 2000],
			['Z', 1850],
			['T', 1354],
		]);
	});

	it('names the three that took longest, and those that were passed', () => {
		const over = run(newAttack(6), ...one('A', 0, 900), ...one('B', 1100, 3000), pass('C', 6000), ...one('D', 6100, 700), ...one('E', 7000, 2000), pass('F', 9900));
		const {ms, solved: count, passed, slowest} = attackResult(over);
		expect(ms).toBe(9700);
		expect(count).toBe(4);
		expect(passed.map(({name}) => name)).toEqual(['C', 'F']);
		expect(slowest.map(({case: {name}, ms: took}) => [name, took])).toEqual([
			['B', 3200],
			['E', 2200],
			['D', 1000],
		]);
	});

	it('goes on while a case is begun again: a lost cube, a window', () => {
		const round = run(newAttack(2), ...one('A', 0, 800), shown(1200), started(1500), shown(60_000), started(61_000), solved('B', 1000));
		expect(attackResult(round).ms).toBe(61_800);
		// Also the first one.
		const first = run(newAttack(1), started(1000), shown(20_000), started(21_000), solved('A', 1000));
		expect(attackResult(first)).toMatchObject({ms: 21_000, slowest: [{ms: 21_000}]});
	});

	it('begins earlier when turns before the first case turn out to belong to it', () => {
		const round = run(newAttack(1), started(1000), started(400), solved('A', 1600));
		expect(attackResult(round).ms).toBe(1600);
	});

	it('passed before the first turn nothing runs yet, all of them passed there is no time', () => {
		const round = run(newAttack(2), shown(100), pass('A', 5000));
		expect(attackClock(round)).toEqual({from: null, ms: null});
		expect(attackResult(run(round, ...one('B', 5100, 900)))).toMatchObject({ms: 900, solved: 1});
		expect(attackResult(run(round, pass('B', 9000)))).toMatchObject({ms: null, solved: 0, slowest: []});
	});

	it('hears nothing after its end, until it is dealt again', () => {
		const over = run(newAttack(1), ...one('A', 0, 900));
		expect(run(over, ...one('B', 1200, 900), pass('C', 5000))).toBe(over);
		expect(run(over, {type: 'deal', count: 21})).toEqual(newAttack(21));
		// The cases are not read yet.
		expect(attackOver(newAttack())).toBe(false);
	});
});
