import Cube from 'cubejs';
import {Search} from '../../../../../shared/scramble/lib/min2phase';
import {F2L_SLOTS, splitCaseName, type F2LSlot} from '../../case_rows';
import {algTurns} from '../../case_cube';
import {CORE_HOLDING, holdingFor, type Holding} from '../../holding';
import {quarterTurnCost} from '../../smart_alg_tracker';
import {faceTurns} from '../../__fixtures__/face_turns';
import {algorithmsOf, casesOf, seeded, seenOn, Solver} from '../__fixtures__/drill';
import {before, inverse, readCube, turned, type CubeState} from '../cube_ops';
import {baseStands, dealPair, pairDone, pairNames} from '../f2l_cases';
import {BROKEN_MS, BROKEN_TURNS, F2LDrill} from '../f2l_drill';
import type {F2LSettings} from '../types';

const CASES = casesOf('F2L');
const names = pairNames(CASES);
/** Takes the front right corner out of the front left slot. */
const ADVANCED = "L' U' L R U R'";
const AUFS = ['', 'U', 'U2', "U'"];
const CORNER: Record<F2LSlot, number> = {front_right: 4, front_left: 5, back_left: 6, back_right: 7};
const EDGE: Record<F2LSlot, number> = {front_right: 8, front_left: 9, back_left: 10, back_right: 11};

/** What the solver of the app finds for this cube really solves it: no piece is flipped or out of place. */
function canBeSolved(state: CubeState): boolean {
	const solution = new Search().solution(state.asString(), 21, 1e9, 0, 0);
	return !solution.startsWith('Error') && turned(state, ...solution.trim().split(/\s+/).filter(Boolean)).isSolved();
}

const newDrill = (settings: Partial<F2LSettings> = {}, holding: Holding = CORE_HOLDING, seed = 1) =>
	new F2LDrill({
		cases: CASES,
		holding,
		settings: {target: null, openSlots: [...F2L_SLOTS], ...settings},
		random: seeded(seed),
	});

/** An algorithm of the library, with its top turn, that solves this slot of the cube on the screen. */
function solutionFor(drill: F2LDrill, slot: F2LSlot): string {
	const {openSlots} = drill.view;
	const facelets = seenOn(drill);
	const state = readCube(facelets);
	const found = CASES.filter(({name}) => splitCaseName(name).slot === slot)
		.flatMap(({algorithm}) => AUFS.map((auf) => `${auf} ${algorithm}`.trim()))
		.find((alg) => {
			const end = turned(state, ...(algTurns(alg) as string[]));
			const up = end.upright();
			const home = up ? turned(end, ...up.split(' ')) : end;
			return baseStands(home, openSlots) && pairDone(home, slot);
		});
	if (!found) throw new Error(`nothing solves ${slot} of ${facelets}`);
	return found;
}

describe('a new pair', () => {
	const random = seeded(7);
	const sets: F2LSlot[][] = [[...F2L_SLOTS], ['front_right'], ['front_right', 'back_right'], ['front_left', 'back_left', 'back_right']];

	it('lies on top or in its own slot, unsolved, and moves no other pair', () => {
		for (const open of sets) {
			let state = open.reduce((cube, slot) => dealPair(cube, slot, random), new Cube());
			for (let i = 0; i < 300; i++) {
				const slot = open[i % open.length];
				const others = open.filter((other) => other !== slot);
				const at = (cube: CubeState) => others.map((other) => [cube.cp.indexOf(CORNER[other]), cube.co[cube.cp.indexOf(CORNER[other])], cube.ep.indexOf(EDGE[other]), cube.eo[cube.ep.indexOf(EDGE[other])]].join());
				// As if this pair was just done.
				const solved = solvePair(state, slot);
				const next = dealPair(solved, slot, random);
				expect(at(next)).toEqual(at(solved));
				expect(baseStands(next, open)).toBe(true);
				expect(pairDone(next, slot)).toBe(false);
				expect([0, 1, 2, 3, CORNER[slot]]).toContain(next.cp.indexOf(CORNER[slot]));
				expect([0, 1, 2, 3, EDGE[slot]]).toContain(next.ep.indexOf(EDGE[slot]));
				state = next;
			}
		}
	});

	it('leaves a cube that can be solved', () => {
		for (const open of sets) {
			let state = open.reduce((cube, slot) => dealPair(cube, slot, random), new Cube());
			for (let i = 0; i < 40; i++) {
				expect(canBeSolved(state)).toBe(true);
				state = dealPair(solvePair(state, open[i % open.length]), open[i % open.length], random);
			}
		}
	});

	it('comes in all 41 ways', () => {
		const seen = new Set<string>();
		let state = dealPair(new Cube(), 'front_right', random);
		for (let i = 0; i < 1500; i++) {
			seen.add(names(state, 'front_right')!.case.name);
			state = dealPair(solvePair(state, 'front_right'), 'front_right', random);
		}
		expect(seen.size).toBe(41);
	});

	/** The pair put into its slot by hand, the pieces there go where it was. */
	function solvePair(state: CubeState, slot: F2LSlot): CubeState {
		for (const alg of CASES.filter(({name}) => name === names(state, slot)!.case.name).flatMap(({algorithm}) => AUFS.map((auf) => `${auf} ${algorithm}`.trim()))) {
			const end = turned(state, ...(algTurns(alg) as string[]));
			const up = end.upright();
			const home = up ? turned(end, ...up.split(' ')) : end;
			if (pairDone(home, slot)) return home;
		}
		throw new Error('not solved');
	}
});

describe('the name of a pair', () => {
	it('is the case each algorithm of the library solves, however the top is turned', () => {
		const wrong = CASES.flatMap((one) =>
			AUFS.filter((auf) => {
				const state = turned(before(algTurns(one.algorithm) as string[]), ...auf.split(' ').filter(Boolean));
				return names(state, splitCaseName(one.name).slot!)?.case.name !== one.name;
			}).map((auf) => `${one.name} ${auf}`)
		);
		expect(wrong).toEqual([]);
	});

	it('is there for each of the four slots at the same time', () => {
		const drill = newDrill();
		const state = readCube(seenOn(drill));
		F2L_SLOTS.forEach((slot) => expect(splitCaseName(names(state, slot)!.case.name).slot).toBe(slot));
	});

	it('comes with the moves of its algorithm and the turn of the top it needs first', () => {
		const movesFrom = (algorithm: string) => {
			const find = pairNames([{category: 'F2L', subset: 'Default', name: 'Any', algorithm}]);
			return AUFS.map((auf) => find(before(algTurns(`${auf} ${algorithm}`) as string[]), 'front_right')!.turns);
		};
		expect(movesFrom("R U R'")).toEqual([3, 4, 4, 4]);
		// Its own first turn and the one of the case are one turn, or none.
		expect(movesFrom("U R U' R'")).toEqual([4, 4, 4, 3]);
		// Out of its slot and in again: the top does not matter.
		expect(movesFrom("R U' R' U R U2 R' U R U' R'")).toEqual([11, 11, 11, 11]);
	});

	it('comes from the second list when a piece is in another open slot, or there is none', () => {
		const one = {category: 'Advanced F2L', subset: 'Default', name: 'Corner in the slot beside', algorithm: ADVANCED};
		const state = before(algTurns(ADVANCED) as string[]);
		expect(state.cp.indexOf(CORNER.front_right)).toBe(CORNER.front_left);
		expect(names(state, 'front_right')).toBeNull();
		expect(pairNames(CASES, [one])(state, 'front_right')?.case).toBe(one);
	});
});

describe('endless F2L', () => {
	const holdings = [CORE_HOLDING, holdingFor('D', 'F'), holdingFor('R', 'U')];

	it('counts the pairs, their wait and their time, and goes on at once', () => {
		for (const holding of holdings) {
			const drill = newDrill({target: 25}, holding, 3);
			const solver = new Solver(drill, holding);
			expect(drill.view).toMatchObject({status: 'ready', index: 1, clock: {from: null, ms: null}, pairs: []});
			for (let i = 0; i < 25; i++) {
				const slot = F2L_SLOTS[(i * 3) % 4];
				const before = seenOn(drill);
				const name = names(readCube(before), slot)!;
				const alg = solutionFor(drill, slot);
				if (i > 0) {
					expect(drill.view).toMatchObject({status: 'running', phase: 'wait', phases: {wait: {from: solver.now}}});
					solver.wait(700);
				}
				const count = solver.turns(alg).length;
				solver.hold(holding);
				solver.play(alg);
				const pair = drill.view.pairs[i];
				expect(pair).toMatchObject({index: i + 1, slot, case: {name: name.case.name}, caseTurns: name.turns});
				expect(pair.solveMs).toBe((count - 1) * 100);
				expect(pair.waitMs).toBe(i === 0 ? null : 800);
				expect(pair.totalMs).toBe(pair.solveMs + (pair.waitMs ?? 0));
				expect(seenOn(drill)).not.toBe(before);
				solver.hold(holding);
			}
			expect(drill.view).toMatchObject({status: 'done', index: 25, broken: 0});
		}
	});

	it('takes any way to a pair, whichever one is solved first', () => {
		const drill = newDrill({openSlots: ['front_right', 'back_right']});
		const solver = new Solver(drill, CORE_HOLDING);
		const solution = new Search().solution(seenOn(drill), 21, 1e9, 0, 0).trim();
		solver.play(solution);
		// The whole cube was solved: both pairs are in, and new ones are there.
		expect(drill.view.pairs.map(({slot}) => slot).sort()).toEqual(['back_right', 'front_right']);
		expect(drill.view.broken).toBeLessThanOrEqual(1);
	});

	it('counts two pairs that one turn finishes, with half of the time each', () => {
		const settings = {openSlots: ['front_right', 'back_right'] as F2LSlot[]};
		for (const target of [null, 10] as const) {
			const drill = newDrill({...settings, target});
			const solver = new Solver(drill, CORE_HOLDING);
			// The way to the cube that one R' solves.
			const toR = inverse(turned(new Cube(), 'R')).multiply(readCube(seenOn(drill)));
			solver.play(new Search().solution(toR.asString(), 21, 1e9, 0, 0).trim());
			expect(drill.view.pairs).toHaveLength(0);
			// That way is a long one without the cross: the clock stands by now.
			expect(drill.view.status).toBe('broken');
			const half = Math.round(drill.view.phases.solve.ms! / 2);
			solver.play("R'");
			expect(drill.view.pairs).toMatchObject(
				['front_right', 'back_right'].map((slot, i) => ({index: i + 1, slot, waitMs: null, solveMs: half, totalMs: half, turns: null}))
			);
			expect(drill.view).toMatchObject({status: 'running', phase: 'wait', index: 3});
		}
	});
});

describe('the cross', () => {
	/** The most quarter turns in a row without the cross and the other three slots. */
	const longestAway = (algorithm: string, slot: F2LSlot) => {
		let state = before(algTurns(algorithm) as string[]);
		let away = 0;
		let most = 0;
		for (const turn of faceTurns(algorithm)) {
			state = turned(state, turn);
			away = baseStands(state, [slot]) ? 0 : away + quarterTurnCost(turn);
			most = Math.max(most, away);
		}
		return most;
	};

	it('is not called broken by any algorithm of ours', () => {
		const most = Math.max(...algorithmsOf('F2L').map(({name, algorithm}) => longestAway(algorithm, splitCaseName(name).slot!)));
		expect(most).toBeLessThan(BROKEN_TURNS);
		expect(most).toBe(12);
	});

	it('is broken after so many turns, and the time goes on where it stood once it is back', () => {
		const drill = newDrill();
		const solver = new Solver(drill, CORE_HOLDING);
		const wrong = Array.from({length: BROKEN_TURNS - 1}, (_, i) => 'RDF'[i % 3]);
		wrong.forEach((turn) => solver.turn(turn));
		expect(drill.view.status).toBe('running');
		solver.turn('D');
		wrong.push('D');
		expect(drill.view).toMatchObject({status: 'broken', broken: 1, clock: {from: null, ms: (BROKEN_TURNS - 1) * 100}});
		const start = drill.view.clock.ms!;
		solver.wait(5000);
		wrong.reverse().forEach((turn) => solver.turn(`${turn}'`));
		expect(drill.view.status).toBe('running');
		expect(solver.now - drill.view.clock.from!).toBe(start);
		expect(drill.view.broken).toBe(1);
	});

	it('is broken when no turn comes for a while, a closed slot too', () => {
		for (const [turns, openSlots] of [['R D', [...F2L_SLOTS]], ["R U R'", ['front_left']]] as [string, F2LSlot[]][]) {
			const drill = newDrill({openSlots});
			const solver = new Solver(drill, CORE_HOLDING);
			solver.play(turns);
			solver.wait(BROKEN_MS - 100);
			expect(drill.view.status).toBe('running');
			solver.wait(150);
			const played = (turns.split(' ').length - 1) * 100;
			expect(drill.view).toMatchObject({status: 'broken', broken: 1, clock: {ms: played + BROKEN_MS}, phases: {solve: {ms: played + BROKEN_MS}}});
		}
	});

	it('is not broken while a turn that leaves it alone is thought about', () => {
		const drill = newDrill();
		const solver = new Solver(drill, CORE_HOLDING);
		solver.play('U');
		solver.wait(60_000);
		expect(drill.view.status).toBe('running');
	});
});

describe('what the screen may ask for', () => {
	const played = () => {
		const drill = newDrill();
		const solver = new Solver(drill, CORE_HOLDING);
		solver.play(solutionFor(drill, 'front_right'));
		solver.hold(CORE_HOLDING);
		return {drill, solver, start: seenOn(drill)};
	};

	it('tries a pair again, and starts over when the cube is gone, with the same number', () => {
		for (const ask of ['retry', 'interrupt'] as const) {
			const {drill, solver, start} = played();
			solver.play("R U R' U'");
			drill[ask]();
			expect(drill.view).toMatchObject({status: 'ready', index: 2, facelets: start, clock: {from: null}, phases: {wait: {from: null}}});
			expect(drill.view.clock.ms).toBe(drill.view.pairs[0].totalMs);
			solver.play(solutionFor(drill, 'back_left'));
			expect(drill.view.pairs[1]).toMatchObject({slot: 'back_left', waitMs: null});
		}
	});

	it('ends, starts over, and takes a new target and other slots', () => {
		const {drill, solver} = played();
		drill.set({openSlots: ['back_right']});
		expect(drill.view).toMatchObject({status: 'ready', index: 2, openSlots: ['back_right']});
		expect(baseStands(readCube(seenOn(drill)), ['back_right'])).toBe(true);
		solver.play(solutionFor(drill, 'back_right'));
		drill.set({target: 25});
		expect(drill.view).toMatchObject({status: 'running', target: 25, index: 3});
		drill.finish();
		expect(drill.view).toMatchObject({status: 'done', index: 2});
		solver.play('R U');
		drill.retry();
		expect(drill.view.pairs).toHaveLength(2);
		drill.restart();
		expect(drill.view).toMatchObject({status: 'ready', index: 1, pairs: [], broken: 0, clock: {ms: null}});
	});

	it('goes on with the pair on the cube when only the target changes, whatever comes with it', () => {
		const {drill, solver} = played();
		solver.play('R U');
		const {facelets, index} = drill.view;
		// The settings window sends all of them.
		drill.set({target: 50, openSlots: [...drill.view.openSlots]});
		expect(drill.view).toMatchObject({status: 'running', target: 50, index, facelets});
	});

	it('leaves a finished round its target, the new one is for the next round', () => {
		const {drill} = played();
		drill.set({target: 10});
		drill.finish();
		drill.set({target: 25});
		expect(drill.view).toMatchObject({status: 'done', target: 10});
		drill.restart();
		expect(drill.view).toMatchObject({status: 'ready', target: 25});
	});

	it('makes a new view for every change and tells who listens', () => {
		const {drill, solver} = played();
		const listener = jest.fn();
		const stop = drill.subscribe(listener);
		const view = drill.view;
		expect(drill.view).toBe(view);
		solver.play('U');
		expect(drill.view).not.toBe(view);
		expect(listener).toHaveBeenCalledTimes(1);
		stop();
		solver.play('U');
		expect(listener).toHaveBeenCalledTimes(1);
	});
});

describe('a lost turn', () => {
	it('is put on the cube when the report shows it', () => {
		const drill = newDrill();
		const solver = new Solver(drill, CORE_HOLDING);
		solver.report();
		const turns = solver.turns(solutionFor(drill, 'front_right'));
		turns.slice(0, -1).forEach((turn) => solver.turn(turn));
		// The last one never arrives, the report has it.
		solver.inHand.move(turns[turns.length - 1]);
		solver.report();
		expect(drill.view.pairs).toHaveLength(0);
		solver.wait(400);
		expect(drill.view.pairs).toHaveLength(1);
	});

	it('is not put on twice when it was only late', () => {
		const drill = newDrill();
		const solver = new Solver(drill, CORE_HOLDING);
		solver.report();
		solver.inHand.move('U');
		solver.report();
		drill.turn({turn: 'U', at: solver.now});
		solver.wait(1000);
		const once = turned(readCube(seenOn(newDrill())), 'U').asString();
		expect(seenOn(drill)).toBe(once);

		// Later than that: the cube has it, and says so.
		solver.inHand.move('U');
		solver.report();
		solver.wait(1000);
		drill.takeBack(['U']);
		drill.turn({turn: 'U', at: solver.now});
		expect(seenOn(drill)).toBe(turned(readCube(once), 'U').asString());
	});

	it('is found behind the turns after it', () => {
		const drill = newDrill();
		const solver = new Solver(drill, CORE_HOLDING);
		const start = readCube(seenOn(drill));
		solver.report();
		solver.inHand.move('R');
		solver.report();
		solver.turn('U');
		solver.report();
		solver.turn("R'");
		solver.report();
		expect(seenOn(drill)).toBe(turned(start, 'R', 'U', "R'").asString());
	});
});
