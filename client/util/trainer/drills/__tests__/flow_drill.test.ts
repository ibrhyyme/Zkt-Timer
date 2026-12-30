import {Search} from '../../../../../shared/scramble/lib/min2phase';
import {getMatchingOLLState, getMatchingPLLState} from '../../../../../shared/util/solve/ll_identification';
import {algTurns} from '../../case_cube';
import {caseStep} from '../../case_step';
import {CORE_HOLDING, holdingAfter, holdingFor, type Holding} from '../../holding';
import {algorithmsOf, casesOf, seeded, seenOn, Solver} from '../__fixtures__/drill';
import {readCube, TOP_TURNS, turned} from '../cube_ops';
import {FlowDrill} from '../flow_drill';
import {pllWays} from '../flow_cases';
import type {DrillTarget} from '../types';

const OLLS = casesOf('OLL');
const PLLS = casesOf('PLL');
const WAYS = pllWays(PLLS);
const SUNE = {category: 'OLL', subset: 'All', name: 'OLL 27', algorithm: "R U R' U R U2 R'"};

const newDrill = (holding: Holding = CORE_HOLDING, seed = 1, target: DrillTarget = null, olls = OLLS, plls = PLLS) =>
	new FlowDrill({olls, plls, holding, settings: {target}, random: seeded(seed)});

/** What solves the PLL on the screen, as written on the line. */
const pllLine = (drill: FlowDrill) => drill.view.line.moves.join(' ');

/** One solve as the lines say. The solver looks at the PLL for a second. */
function solve(drill: FlowDrill, solver: Solver): void {
	solver.play(drill.view.oll.algorithm);
	solver.wait(1000);
	solver.play(pllLine(drill));
}

describe('OLL to PLL', () => {
	it('goes on without a stop, whatever is on top, and keeps every time', () => {
		for (const [top, front] of [['U', 'F'], ['D', 'F'], ['R', 'U']] as const) {
			const holding = holdingFor(top, front);
			const drill = newDrill(holding, 3, 25);
			const solver = new Solver(drill, holding);
			expect(drill.view).toMatchObject({status: 'ready', index: 1, phase: 'oll', named: false, clock: {from: null, ms: null}});
			for (let i = 0; i < 25; i++) {
				const {oll} = drill.view;
				const from = solver.now;
				solver.play(oll.algorithm);
				expect(drill.view).toMatchObject({status: 'running', phase: 'recognition', named: false, oll});
				expect(drill.view.pll).not.toBeNull();
				const {pll} = drill.view;
				expect(getMatchingPLLState(seenOn(drill))?.case.replace(/ perm$/, '')).toBe(pll!.name.replace(/ perm$/, ''));
				const ollMs = solver.now - from - 100;
				solver.wait(1000);
				const [first] = drill.view.line.moves;
				const looked = first[0] === 'U' ? (first === 'U2' ? 200 : 100) : 0;
				solver.play(pllLine(drill));
				const done = drill.view.solves[i];
				expect(done).toMatchObject({index: i + 1, oll, ollMs, pll: {case: pll, recognitionMs: 1100 + looked}, clean: true});
				expect(done.totalMs).toBe(solver.now - from - 100);
				expect(done.ollMs + done.pll!.recognitionMs + done.pll!.solveMs).toBe(done.totalMs);
			}
			expect(drill.view).toMatchObject({status: 'done', index: 25});
		}
	});

	it('brings every OLL once before one comes again, and all 21 PLLs', () => {
		const drill = newDrill(CORE_HOLDING, 11);
		const solver = new Solver(drill, CORE_HOLDING);
		for (let i = 0; i < 114; i++) solve(drill, solver);
		const {solves} = drill.view;
		for (const round of [solves.slice(0, 57), solves.slice(57)]) {
			expect(new Set(round.map(({oll}) => oll.name)).size).toBe(57);
		}
		expect(new Set(solves.slice(0, 21).map(({pll}) => pll!.case.name)).size).toBe(21);
		expect(solves.every(({clean}) => clean)).toBe(true);
	});

	it('shows the OLL it names, on a cube that can be solved', () => {
		const drill = newDrill(holdingFor('D', 'F'), 5);
		for (let i = 0; i < 60; i++) {
			const state = readCube(seenOn(drill));
			expect(new Search().solution(state.asString(), 21, 1e9, 0, 0)).not.toMatch(/Error/);
			expect(getMatchingOLLState(seenOn(drill))?.case.replace(/\D/g, '')).toBe(drill.view.oll.name.replace(/\D/g, ''));
			drill.restart();
		}
	});
});

describe('the OLL', () => {
	it('is found with any front, and the PLL has the colours of that one', () => {
		for (const front of ['F', 'R', 'B', 'L'] as const) {
			const drill = newDrill(CORE_HOLDING, 9);
			const held = holdingFor('U', front);
			const solver = new Solver(drill, held);
			const start = readCube(seenOn(drill));
			solver.play(drill.view.oll.algorithm);
			expect(drill.view.holding.frontFace).toBe(front);
			// What was seen, with the algorithm on it, wherever the front is.
			const seen = turned(start, ...(algTurns(drill.view.oll.algorithm) as string[]));
			expect(seenOn(drill)).toBe(home(seen));
			solver.wait(500);
			solver.play(pllLine(drill));
			expect(drill.view.solves).toHaveLength(1);
			expect(drill.view.solves[0].clean).toBe(true);
			// The next one is held like this too.
			expect(drill.view.holding.frontFace).toBe(front);
		}
	});

	const home = (state: any) => {
		const up = state.upright();
		return (up ? turned(state, ...up.split(' ')) : state).asString();
	};

	it('ends with its step when it is solved another way, and the PLL is the one that is left', () => {
		let other = 0;
		for (const one of algorithmsOf('OLL').filter((_, i) => i % 5 === 0)) {
			const olls = OLLS.filter(({name}) => name === one.name);
			const drill = newDrill(CORE_HOLDING, 13, null, olls);
			const solver = new Solver(drill, CORE_HOLDING);
			const start = readCube(seenOn(drill));
			const alg = TOP_TURNS.map(([auf = '']) => `${auf} ${one.algorithm}`.trim()).find((text) =>
				caseStep('OLL', '')!(home(turned(start, ...(algTurns(text) as string[]))))
			);
			if (!alg) continue;
			solver.play(alg);
			if (drill.view.solves.length > 0) continue; // skipped
			expect([one.name, one.algorithm, drill.view.phase]).toEqual([one.name, one.algorithm, 'recognition']);
			const {pll} = drill.view;
			if (pll!.name !== WAYS.get(seenOn(drill))!.case.name) throw new Error('another PLL');
			solver.wait(500);
			solver.play(pllLine(drill));
			expect(drill.view.solves).toHaveLength(1);
			expect(drill.view.solves[0]).toMatchObject({clean: true, pll: {case: pll}});
			other++;
		}
		expect(other).toBeGreaterThan(20);
	});

	it('that leaves no PLL is a solve without one', () => {
		const drill = newDrill(CORE_HOLDING, 1);
		const solver = new Solver(drill, CORE_HOLDING);
		const solution = new Search().solution(seenOn(drill), 21, 1e9, 0, 0).trim();
		solver.play(solution);
		expect(drill.view).toMatchObject({status: 'ready', index: 2});
		const [done] = drill.view.solves;
		expect(done.pll).toBeNull();
		expect(done.totalMs).toBe(done.ollMs);
	});

	it('that leaves no PLL but a turn of the top is over with that turn, which belongs to the solve', () => {
		const found = new Set<string>();
		for (let seed = 1; seed < 60 && found.size < 2; seed++) {
			const drill = newDrill(CORE_HOLDING, seed);
			const solver = new Solver(drill, CORE_HOLDING);
			const {oll} = drill.view;
			const solution = new Search().solution(seenOn(drill), 21, 1e9, 0, 0).trim().split(/\s+/);
			const last = solution.pop()!;
			if (last[0] !== 'U' || found.has(last)) continue;
			found.add(last);
			solver.play(solution.join(' '));
			const ollMs = solver.now - 100;
			const none = {from: null, ms: null};
			expect(drill.view).toMatchObject({status: 'running', index: 1, oll, pll: null, line: {moves: [last], done: 0, fix: []}});
			expect(drill.view.phases).toMatchObject({recognition: none, pll: none});
			expect(drill.view.phases.oll.from).toBeNull();
			expect(drill.view.clock.from).not.toBeNull();
			solver.wait(700);
			solver.play('R');
			expect(drill.view.line).toMatchObject({moves: [last], tone: 'wrong', fix: ["R'"]});
			solver.play(`R' ${last}`);
			expect(drill.view).toMatchObject({status: 'ready', index: 2});
			const [done] = drill.view.solves;
			expect(done.pll).toBeNull();
			expect(done.totalMs - done.ollMs).toBeGreaterThan(700);
			expect(done.ollMs).toBeLessThanOrEqual(ollMs);
		}
		expect(found.size).toBe(2);
	});

	it('says a wrong turn and what takes it back, and the solve is not clean', () => {
		const drill = newDrill(CORE_HOLDING, 2, null, [SUNE]);
		const solver = new Solver(drill, CORE_HOLDING);
		solver.play('R U');
		expect(drill.view).toMatchObject({named: true, line: {done: 2, tone: null, fix: []}});
		solver.play('F');
		expect(drill.view.line).toMatchObject({done: 2, tone: 'wrong', fix: ["F'"]});
		solver.play("F'");
		expect(drill.view.line).toMatchObject({done: 2, tone: null, fix: []});
		solver.play("R' U R U");
		expect(drill.view.line).toMatchObject({done: 5, tone: 'half', fix: []});
		solver.play("U R'");
		solver.play(pllLine(drill));
		expect(drill.view.solves[0].clean).toBe(false);
	});
});

describe('the PLL', () => {
	const T = PLLS.find(({name}) => name === 'T perm')!;

	/** A drill that stands at this PLL, this many top turns away from its algorithm. */
	function atPll(name: string, first: number) {
		const plls = PLLS.filter((one) => one.name === name);
		for (let seed = 1; ; seed++) {
			const drill = newDrill(CORE_HOLDING, seed, null, [SUNE], plls);
			const solver = new Solver(drill, CORE_HOLDING);
			solver.play(SUNE.algorithm);
			const way = WAYS.get(seenOn(drill));
			if (way?.case.name === name && way.first === first) return {drill, solver, way};
		}
	}

	it('is looked at until a turn that is not of the top', () => {
		const {drill, solver} = atPll('T perm', 1);
		solver.wait(300);
		solver.play("U' U U");
		expect(drill.view).toMatchObject({phase: 'recognition', named: false, pll: T, line: {tone: null}});
		solver.play('R');
		expect(drill.view).toMatchObject({phase: 'pll', named: true, phases: {recognition: {from: null, ms: 700}}});
	});

	it('has its top turns on the line, and a half one is half', () => {
		const {drill, solver} = atPll('T perm', 2);
		expect(drill.view.line).toMatchObject({done: 0, tone: null});
		expect(drill.view.line.moves[0]).toBe('U2');
		solver.play('U');
		expect(drill.view.line).toMatchObject({done: 0, tone: 'half'});
		solver.play('U');
		expect(drill.view.line).toMatchObject({done: 1, tone: null});
		solver.play("R U R'");
		expect(drill.view.line).toMatchObject({done: 4, tone: null});
	});

	it('is followed with the front it is made from, when the cube was turned in the hand', () => {
		for (const first of [1, 2, 3]) {
			const {drill, solver, way} = atPll('T perm', first);
			const cube = seenOn(drill);
			// Turned so that no top turn is needed: the other way to do the same.
			solver.play(['', 'y', 'y2', "y'"][first]);
			expect(seenOn(drill)).toBe(cube);
			solver.play(way.moves.join(' '));
			expect(drill.view.line.tone).not.toBe('wrong');
			if (drill.view.solves.length === 0) solver.play(TOP_TURNS[leftOf(drill)].join(' '));
			expect(drill.view.solves).toHaveLength(1);
			expect(drill.view.solves[0]).toMatchObject({clean: true, pll: {case: T}});
		}
	});

	const leftOf = (drill: FlowDrill) =>
		TOP_TURNS.findIndex((turns) => turned(readCube(seenOn(drill)), ...turns).isSolved());

	it('needs the last top turn, and says it when it is the wrong one', () => {
		for (let seed = 1, seen = 0; seen < 3; seed++) {
			const drill = newDrill(CORE_HOLDING, seed, null, [SUNE]);
			const solver = new Solver(drill, CORE_HOLDING);
			solver.play(SUNE.algorithm);
			const {last, first, moves} = WAYS.get(seenOn(drill))!;
			if (last === 0) continue;
			seen++;
			solver.play([...TOP_TURNS[first], ...moves].join(' '));
			const count = drill.view.line.moves.length;
			expect(drill.view).toMatchObject({status: 'running', phase: 'pll', line: {done: count - 1, tone: null}});
			// The other way round.
			solver.play(last === 1 ? "U'" : 'U');
			if (last === 1) expect(drill.view.line.moves[count - 1]).toBe('U2');
			solver.play(TOP_TURNS[leftOf(drill)].join(' '));
			expect(drill.view).toMatchObject({status: 'ready', index: 2});
			expect(drill.view.solves[0].clean).toBe(true);
		}
	});

	it('can be solved with any algorithm, and a wrong turn is no other algorithm', () => {
		const {drill, solver} = atPll('T perm', 0);
		const solution = new Search().solution(seenOn(drill), 21, 1e9, 0, 0).trim();
		solver.play(solution);
		expect(drill.view.solves).toHaveLength(1);
		expect(drill.view.solves[0]).toMatchObject({clean: true, pll: {case: T}});

		const again = atPll('T perm', 0);
		again.solver.play("R U F F' R' U' R' F R2 U' R' U' R U R' F'");
		again.solver.play(TOP_TURNS[Math.max(0, leftOf(again.drill))].join(' '));
		expect(again.drill.view.solves).toHaveLength(1);
		expect(again.drill.view.solves[0].clean).toBe(false);
	});
});

describe('what the screen may ask for', () => {
	it('starts this solve over, wherever it is, with the same OLL and number', () => {
		for (const ask of ['retry', 'interrupt'] as const) {
			for (const until of ['oll', 'recognition', 'pll'] as const) {
				const drill = newDrill(CORE_HOLDING, 21);
				const solver = new Solver(drill, CORE_HOLDING);
				solve(drill, solver);
				const {facelets, oll, line} = drill.view;
				if (until === 'oll') solver.play('R');
				else solver.play(oll.algorithm);
				if (until === 'pll') solver.play(`${pllLine(drill).split(' ').slice(0, 4).join(' ')}`);
				drill[ask]();
				expect(drill.view).toMatchObject({status: 'ready', index: 2, facelets, oll, line, pll: null, phase: 'oll'});
				expect(drill.view.clock).toEqual({from: null, ms: drill.view.solves[0].totalMs});
				expect(drill.view.phases).toEqual({oll: NONE, recognition: NONE, pll: NONE});
				solver.hold(drill.view.holding);
				solve(drill, solver);
				expect(drill.view.solves).toHaveLength(2);
			}
		}
	});
	const NONE = {from: null, ms: null};

	it('leaves a finished round its target, the new one is for the next round', () => {
		const drill = newDrill(CORE_HOLDING, 1, 10);
		drill.finish();
		drill.set({target: 25});
		expect(drill.view).toMatchObject({status: 'done', target: 10});
		drill.restart();
		expect(drill.view).toMatchObject({status: 'ready', target: 25});
	});

	it('ends, starts over, and takes another holding', () => {
		const drill = newDrill(CORE_HOLDING, 4);
		const solver = new Solver(drill, CORE_HOLDING);
		solve(drill, solver);
		const seen = seenOn(drill);
		drill.hold(holdingFor('D', 'F'));
		expect(drill.view).toMatchObject({status: 'ready', index: 2, holding: {topFace: 'D'}});
		expect(seenOn(drill)).toBe(seen);
		solver.hold(drill.view.holding);
		solve(drill, solver);
		solver.play(drill.view.oll.algorithm);
		drill.finish();
		expect(drill.view).toMatchObject({status: 'done', index: 2});
		solver.play('R U');
		expect(drill.view.solves).toHaveLength(2);
		drill.restart();
		expect(drill.view).toMatchObject({status: 'ready', index: 1, solves: []});
	});
});

describe('the gyroscope', () => {
	it('has the OLL drawn for the front it sees, until it is begun', () => {
		const drill = newDrill(CORE_HOLDING, 8);
		const seen = seenOn(drill);
		drill.see(holdingFor('U', 'R'));
		expect(drill.view).toMatchObject({status: 'ready', holding: {topFace: 'U', frontFace: 'R'}});
		expect(seenOn(drill)).toBe(seen);
		// Tipped over it is no other front.
		drill.see(holdingFor('F', 'U'));
		expect(drill.view.holding.frontFace).toBe('R');
		const solver = new Solver(drill, holdingFor('U', 'R'));
		solver.play('R');
		drill.see(CORE_HOLDING);
		expect(drill.view).toMatchObject({status: 'running', holding: {frontFace: 'R'}});
	});

	it('is told which front the OLL was made with, and whether it was followed to its end', () => {
		const drill = newDrill(CORE_HOLDING, 9, null, [SUNE]);
		const solver = new Solver(drill, holdingFor('U', 'B'));
		const told: unknown[] = [];
		for (const turn of solver.turns(SUNE.algorithm)) {
			solver.turn(turn);
			if (drill.told) told.push(drill.told);
		}
		expect(told).toMatchObject([
			{holding: {frontFace: 'B'}, now: {frontFace: 'B'}, changed: true, followed: false},
			{holding: {frontFace: 'B'}, now: {frontFace: 'B'}, changed: false, followed: true, moves: SUNE.algorithm.split(' ')},
		]);
		solver.wait(200);
		expect(drill.told).toBeNull();
	});

	it('is told how the cube is held after every turn, with only the last top turn left too', () => {
		// It leaves the cube tipped in the hand.
		const aa = {...PLLS.find(({name}) => name === 'Aa perm')!, algorithm: "x R' U R' D2 R U' R' D2 R2"};
		const drill = newDrill(CORE_HOLDING, 4, null, [SUNE], [aa]);
		const solver = new Solver(drill, CORE_HOLDING);
		let left = 0;
		for (let i = 0; i < 12; i++) {
			let {holding} = drill.view;
			solver.play(SUNE.algorithm);
			solver.wait(500);
			({holding} = drill.view);
			const {moves} = drill.view.line;
			solver.hold(holding);
			for (const move of moves.slice(0, -1)) solver.play(move);
			const {index, status} = drill.view;
			if (index === i + 1 && status === 'running' && /^U/.test(moves[moves.length - 1])) {
				left++;
				expect(drill.heldNow()).toEqual(holdingAfter(holding, moves.slice(0, -1)));
			}
			// Tipped back for the top.
			solver.hold(holding);
			solver.play(moves[moves.length - 1]);
			solver.hold(drill.view.holding);
		}
		expect(left).toBeGreaterThan(2);
	});

	it('is told nothing by an OLL solved another way', () => {
		const drill = newDrill(CORE_HOLDING, 1);
		const solver = new Solver(drill, CORE_HOLDING);
		for (const turn of solver.turns(new Search().solution(seenOn(drill), 21, 1e9, 0, 0).trim())) {
			solver.turn(turn);
			expect(drill.told?.followed ?? false).toBe(false);
		}
	});
});

describe('a lost turn', () => {
	it('is found in the reports, in the OLL and in the PLL, one or more of them', () => {
		for (const lost of [[3], [3, 4], [12], [12, 13]]) {
			const drill = newDrill(CORE_HOLDING, 6);
			const solver = new Solver(drill, CORE_HOLDING);
			solver.report();
			let made = 0;
			const play = (alg: string) =>
				solver.turns(alg).forEach((turn) => {
					if (lost.includes(made++)) solver.inHand.move(turn);
					else solver.turn(turn);
					solver.report();
				});
			play(drill.view.oll.algorithm);
			solver.wait(400);
			expect([lost, drill.view.phase]).toEqual([lost, 'recognition']);
			play(pllLine(drill));
			solver.wait(400);
			expect([lost, drill.view.solves.length]).toEqual([lost, 1]);
		}
	});
});
