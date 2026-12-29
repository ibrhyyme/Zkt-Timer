import Cube from 'cubejs';
import {getDefaultFrontFace, getAdjacentFaces} from '../algorithm_engine';
import {algTurns, heldRotation, invertTurns} from '../case_cube';
import {caseStep} from '../case_step';
import {FrontFinder, type CaseToSolve, type FrontFinderOps, type FrontFinderResult} from '../front_finder';
import {holdingAfter, holdingFor, type Holding} from '../holding';
import {faceTurns} from '../__fixtures__/face_turns';
import type {CubeFace} from '../../../components/trainer/types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const library = require('../../../../public/trainer/default-algs.json') as Record<
	string,
	{subset: string; algorithms: {name: string; algorithm: string; alternatives?: string[]}[]}[]
>;

// cubejs reads neither U2' nor U3.
const toCubejsMove = (move: string) =>
	move.includes('3') ? move[0] + (move.endsWith("'") ? '' : "'") : move.includes('2') ? move.replace("'", '') : move;

/** The cube that takes `cube` back to solved. */
function inverse(cube: any): any {
	const {cp, co, ep, eo} = cube.toJSON();
	const back = new Cube().toJSON();
	cp.forEach((piece: number, i: number) => {
		back.cp[piece] = i;
		back.co[piece] = (3 - co[i]) % 3;
	});
	ep.forEach((piece: number, i: number) => {
		back.ep[piece] = i;
		back.eo[piece] = eo[i];
	});
	return new Cube(back);
}

const ops: FrontFinderOps<any> = {
	apply(state, move) {
		const next = state.clone();
		next.move(toCubejsMove(move));
		return next;
	},
	normalize(state) {
		const next = state.clone();
		const up = next.upright();
		if (up) next.move(up);
		return next;
	},
	same: (a, b) =>
		a.cp.every((v: number, i: number) => v === b.cp[i] && a.co[i] === b.co[i]) &&
		a.ep.every((v: number, i: number) => v === b.ep[i] && a.eo[i] === b.eo[i]),
	carry: (state, start, end) => state.clone().multiply(inverse(start)).multiply(end),
	read: (facelets) => (Cube.fromString(facelets).asString() === facelets ? Cube.fromString(facelets) : null),
	write: (state) => state.asString(),
};

const SOLVED = new Cube().asString();
const TOP: CubeFace = 'D';
const SHOWN = getDefaultFrontFace(TOP);
const FRONTS = [SHOWN, ...getAdjacentFaces(TOP).filter((front) => front !== SHOWN)];
const HOLDINGS = FRONTS.map((front) => holdingFor(TOP, front));

/** The turns the cube reports when the solver, holding it this way, turns these sides. */
function reported(sides: string[], {side}: Holding): string[] {
	const faces = Object.keys(side) as CubeFace[];
	return sides.map((turn) => faces.find((face) => side[face] === turn[0]) + turn.slice(1));
}

const statesAfter = (turns: string[], from = SOLVED) => {
	const cube = Cube.fromString(from);
	turns.forEach((turn) => cube.move(turn));
	return cube.asString();
};

function newFinder(alg: string, holdings = HOLDINGS, from = SOLVED) {
	const finder = new FrontFinder<any>(ops);
	finder.setBaseline(from);
	finder.load(algTurns(alg) as string[], holdings, new Cube());
	return finder;
}

const run = (finder: FrontFinder<any>, turns: string[], masked = false) =>
	turns.map((turn) => finder.push(turn, masked) as FrontFinderResult);

const Z_PERM = "M2' U' M2 U' M' U2 M2 U2 M' U2";
const T_PERM = "R U R' U' R' F R2 U' R' U' R U R' F'";
const INVERSE_T = "F R U' R' U R U R2 F' R U R U' R'";

describe('FrontFinder', () => {
	// Every OLL and PLL algorithm, from a cube that is not solved, held with each of the four fronts.
	const cases = ['OLL', 'PLL'].flatMap((category) =>
		library[category].flatMap((subset) => subset.algorithms.map((a) => [category, a.algorithm] as [string, string]))
	);

	it.each(FRONTS)('the whole OLL and PLL library completes without a mistake with %s in front', (front) => {
		expect(cases.length).toBeGreaterThan(70);
		const held = holdingFor(TOP, front);
		const from = statesAfter("R U2 F' L D B2 R' U F2".split(' '));
		const failures: string[] = [];
		for (const [category, alg] of cases) {
			const finder = newFinder(alg, HOLDINGS, from);
			const results = run(finder, reported(faceTurns(alg), held));
			const clean =
				results.every((r) => r && !r.mistake && r.verdict !== 'wrong' && r.verdict !== 'undo') &&
				results[results.length - 1].completed &&
				!finder.hadMistakes();
			if (!clean) failures.push(`${category}: ${alg}`);
		}
		expect(failures).toEqual([]);
	});

	it.each(FRONTS)('finds %s in front, and the next case starts from it', (front) => {
		const held = holdingFor(TOP, front);
		const finder = newFinder(T_PERM);
		run(finder, reported(faceTurns(T_PERM), held));
		expect(finder.getHolding().rotation).toBe(held.rotation);

		const order = [finder.getHolding(), ...HOLDINGS.filter((h) => h.rotation !== finder.getHolding().rotation)];
		finder.load(algTurns(T_PERM) as string[], order, new Cube());
		const results = run(finder, reported(faceTurns(T_PERM), held));
		expect(results.every((r) => r.verdict === 'match' || r.verdict === 'partial')).toBe(true);
		expect(results.some((r) => r.frontChanged)).toBe(false);
	});

	it('shows the first turn of another front as pending and changes on the second', () => {
		const finder = newFinder(T_PERM);
		const [first, second] = run(finder, reported(['R', 'U'], HOLDINGS[1]));
		expect(first).toMatchObject({verdict: 'partial', partial: true, undecided: true, mistake: false, started: true, frontChanged: false});
		expect(second).toMatchObject({verdict: 'match', undecided: false, matchedCount: 2, bad: [], frontChanged: true});
		expect(finder.getHolding()).toBe(HOLDINGS[1]);
	});

	it('a turn half done with the shown front is no question of the front', () => {
		const [half] = run(newFinder("R2 U R U R' U' R' U' R' U R'"), reported(['R'], HOLDINGS[0]));
		expect(half).toMatchObject({verdict: 'partial', partial: true, undecided: false});
	});

	it('keeps the shown front while U turns and M2 fit more than one', () => {
		const alg = "M2 U M2 U2 M2 U M2";
		const results = run(newFinder(alg), reported(faceTurns(alg), HOLDINGS[0]));
		expect(results.some((r) => r.frontChanged)).toBe(false);
		expect(results[results.length - 1].completed).toBe(true);
	});

	it('a wrong first turn that reads as another front, taken back: the front stays and the attempt completes', () => {
		for (const wrong of ['F', 'B', 'L']) {
			const finder = newFinder(T_PERM);
			const results = run(finder, reported([wrong, `${wrong}'`, ...faceTurns(T_PERM)], HOLDINGS[0]));
			expect(results[1]).toMatchObject({verdict: 'undo', bad: [], matchedCount: 0, mistake: false});
			expect(results.some((r) => r.frontChanged)).toBe(false);
			expect(results[results.length - 1].completed).toBe(true);
			// It was a wrong turn, and with the front it was made in it counts as one.
			expect(finder.hadMistakes()).toBe(true);
		}
	});

	it('a wrong first turn that is not taken back is an error from the next turn on', () => {
		const results = run(newFinder(T_PERM), reported(['F', 'R'], HOLDINGS[0]));
		expect(results[0]).toMatchObject({verdict: 'partial', mistake: false});
		expect(results[1]).toMatchObject({verdict: 'wrong', mistake: true, frontChanged: false});
		expect(results[1].bad).toHaveLength(2);
	});

	describe('once a case was completed with a front', () => {
		const inOrder = (first: Holding) => [first, ...HOLDINGS.filter((h) => h !== first)];
		/** T perm completed with this front, the next T perm loaded. */
		const confirmed = (held: Holding) => {
			const finder = newFinder(T_PERM);
			run(finder, reported(faceTurns(T_PERM), held));
			finder.load(algTurns(T_PERM) as string[], inOrder(finder.getHolding()), new Cube());
			return finder;
		};

		it.each([0, 1, 2, 3])('a wrong first turn is an error at once and counts once (front %#)', (i) => {
			for (const wrong of ['F', 'B', 'L']) {
				const finder = confirmed(HOLDINGS[i]);
				const [first, undo] = run(finder, reported([wrong, `${wrong}'`], HOLDINGS[i]));
				expect(first).toMatchObject({verdict: 'wrong', partial: false, mistake: true, frontChanged: false});
				expect(first.bad).toHaveLength(1);
				expect(undo).toMatchObject({verdict: 'undo', mistake: false, bad: []});
				const rest = run(finder, reported(faceTurns(T_PERM), HOLDINGS[i]));
				expect(rest.some((r) => r.mistake || r.frontChanged)).toBe(false);
				expect(rest[rest.length - 1].completed).toBe(true);
				expect(finder.hadMistakes()).toBe(true);
			}
		});

		it('another front is still found, and the turns the old one misread are no mistakes', () => {
			for (const before of HOLDINGS) {
				for (const now of HOLDINGS.filter((h) => h !== before)) {
					const finder = confirmed(before);
					const results = run(finder, reported(faceTurns(T_PERM), now));
					expect(results[0]).toMatchObject({verdict: 'wrong', mistake: true});
					expect(results[1]).toMatchObject({verdict: 'match', frontChanged: true});
					expect(results.slice(1).some((r) => r.mistake)).toBe(false);
					expect(results[results.length - 1].completed).toBe(true);
					expect(finder.getHolding()).toBe(now);
					expect(finder.hadMistakes()).toBe(false);
				}
			}
		});

		it('a case that fits two fronts confirms neither', () => {
			const hPerm = 'M2 U M2 U2 M2 U M2';
			const finder = newFinder(hPerm);
			run(finder, reported(faceTurns(hPerm), HOLDINGS[0]));
			finder.load(algTurns(T_PERM) as string[], HOLDINGS, new Cube());
			const [first] = run(finder, reported(['R'], HOLDINGS[1]));
			expect(first).toMatchObject({verdict: 'partial', mistake: false});
		});
	});

	it.each(["U R U R' U R U2 R'", "U2 R U R' U R U2 R'", "M2 U M U2 M' U M2", Z_PERM])(
		'%s: starts the same for more than one front, completes with each',
		(alg) => {
			for (const masked of [false, true]) {
				for (const held of HOLDINGS) {
					const finder = newFinder(alg);
					const results = run(finder, reported(faceTurns(alg), held), masked);
					expect(results.some((r) => r.mistake)).toBe(false);
					expect(results.slice(0, -1).some((r) => r.completed)).toBe(false);
					expect(results[results.length - 1].completed).toBe(true);
					// This Z perm reads the same from the back: that front stays as good as the one held.
					if (alg !== Z_PERM) expect(finder.getHolding()).toBe(held);
				}
			}
		}
	);

	it('a wrong turn mid way does not change the front', () => {
		const finder = newFinder(T_PERM);
		const results = run(finder, reported(['R', 'U', 'F', "F'", ...faceTurns(T_PERM).slice(2)], HOLDINGS[2]));
		expect(results[2]).toMatchObject({verdict: 'wrong', mistake: true, frontChanged: false});
		expect(results[results.length - 1].completed).toBe(true);
		expect(finder.getHolding()).toBe(HOLDINGS[2]);
		expect(finder.hadMistakes()).toBe(true);
	});

	it('moves hidden: completes with any front', () => {
		for (const held of HOLDINGS) {
			const finder = newFinder(T_PERM);
			const results = run(finder, reported(faceTurns(T_PERM), held), true);
			expect(results.slice(0, -1).some((r) => r.completed)).toBe(false);
			expect(results[results.length - 1].completed).toBe(true);
			expect(finder.getHolding()).toBe(held);
		}
	});

	describe('an algorithm another front sees the end of before its last turn', () => {
		// N perms: whoever sits opposite sees the case solved before the U2.
		const early = ["R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R' U2", "r' D' F r U' r' F' D r2 U r' U' r' F r F' U2"];

		it.each(early)('ends with that turn, with any front: %s', (alg) => {
			for (const held of HOLDINGS) {
				const finder = newFinder(alg);
				const turns = reported(faceTurns(alg), held);
				const cube = new Cube();
				const ends = turns.map((turn) => {
					cube.move(turn);
					return !!finder.push(turn)?.completed || finder.reportState(cube.asString()).completed;
				});
				expect(ends.indexOf(true)).toBe(turns.length - 1);
				expect(finder.hadMistakes()).toBe(false);
				expect(finder.getHolding()).toBe(held);
			}
		});

		it('a report that has turns nobody told still ends it for any front', () => {
			for (const held of HOLDINGS) {
				const finder = newFinder(early[0]);
				const turns = reported(faceTurns(early[0]), held);
				run(finder, turns.slice(0, 3));
				expect(finder.reportState(statesAfter(turns)).completed).toBe(true);
			}
		});

		it('goes on on the shown one after a wrong turn there', () => {
			const finder = newFinder(early[0]);
			const turns = reported(faceTurns(early[0]), HOLDINGS[0]);
			run(finder, turns.slice(0, -2));
			const [wrong, back, half, last] = run(finder, reported(['F', "F'", 'U', 'U'], HOLDINGS[0]));
			expect(wrong).toMatchObject({verdict: 'wrong', completed: false});
			expect([back, half].some((result) => result.completed)).toBe(false);
			expect(last).toMatchObject({completed: true, frontChanged: false});
		});
	});

	it('the state report completes the algorithm for another front, once, and never on a first turn taken back', () => {
		const turns = reported(faceTurns(T_PERM), HOLDINGS[3]);
		const finder = newFinder(T_PERM);
		run(finder, [turns[0], turns[0].endsWith("'") ? turns[0][0] : `${turns[0]}'`]);
		expect(finder.reportState(SOLVED).completed).toBe(false);
		run(finder, turns.slice(0, -1));
		expect(finder.reportState(statesAfter(turns))).toMatchObject({completed: true});
		expect(finder.getHolding()).toBe(HOLDINGS[3]);
		expect(finder.reportState(statesAfter(turns)).completed).toBe(false);
	});

	describe('the gaps between two cases, for every front', () => {
		it.each(FRONTS)('turns that go on without a pause start the next case (%s in front)', (front) => {
			const turns = reported(faceTurns(T_PERM), holdingFor(TOP, front));
			const finder = newFinder(T_PERM);
			run(finder, turns);
			expect(finder.push(turns[0])).toBeNull();
			expect(finder.push(turns[1])).toBeNull();
			expect(finder.load(algTurns(T_PERM) as string[], HOLDINGS, new Cube())).toBe(2);
			const results = run(finder, turns);
			expect(results[results.length - 1].completed).toBe(true);
			expect(finder.hadMistakes()).toBe(false);
		});

		it.each(FRONTS)('turns that are not the next case only move the start (%s in front)', (front) => {
			const held = holdingFor(TOP, front);
			const finder = newFinder(T_PERM);
			run(finder, reported(faceTurns(T_PERM), held));
			reported(['U', 'D'], held).forEach((turn) => finder.push(turn));
			expect(finder.load(algTurns(T_PERM) as string[], HOLDINGS, new Cube())).toBe(0);
			const results = run(finder, reported(faceTurns(T_PERM), held));
			expect(results[results.length - 1].completed).toBe(true);
			expect(finder.hadMistakes()).toBe(false);
		});

		it.each(FRONTS)('a turn already in the reported state is not counted twice (%s in front)', (front) => {
			const turns = reported(faceTurns(T_PERM), holdingFor(TOP, front));
			const finder = newFinder(T_PERM);
			finder.setBaseline(statesAfter([turns[0]]));
			finder.takeBack([turns[0]]);
			const results = run(finder, turns);
			expect(results[results.length - 1].completed).toBe(true);
			expect(finder.hadMistakes()).toBe(false);
		});
	});

	it('a cube that was brought to the next case has nothing before it', () => {
		const held = HOLDINGS[0];
		const finder = newFinder(T_PERM);
		run(finder, reported(faceTurns(T_PERM), held));
		// The scramble, which the finder is not told about, after a U turn too many.
		run(finder, reported(['U'], held));
		finder.arrive(statesAfter(reported(faceTurns(INVERSE_T), held)), held);
		expect(finder.load(algTurns(T_PERM) as string[], [held], new Cube())).toBe(0);
		const results = run(finder, reported(faceTurns(T_PERM), held));
		expect(results[0]).toMatchObject({started: true, givenBack: 0, verdict: 'match'});
		expect(results[results.length - 1].completed).toBe(true);
		expect(finder.coreState()).toBe(SOLVED);
	});

	it('a case that is passed over leaves the cube held as it was brought there', () => {
		const chosen = holdingFor('D', 'F');
		const held = holdingFor('D', 'L');
		const finder = newFinder(T_PERM);
		expect(finder.nextHoldings('PLL', chosen)[0]).not.toMatchObject({frontFace: 'L'});
		finder.arrive(SOLVED, held);
		finder.load(algTurns(T_PERM) as string[], [held], new Cube());
		expect(finder.nextHoldings('OLL', chosen)[0]).toMatchObject({topFace: 'D', frontFace: 'L'});
		expect(finder.getLeft()).toMatchObject({topFace: 'D', frontFace: 'L'});
	});

	it('reset starts the attempt over from a solved cube', () => {
		const finder = newFinder(T_PERM);
		run(finder, reported(['F', 'L'], HOLDINGS[0]));
		finder.reset(SOLVED);
		expect(finder.hadMistakes()).toBe(false);
		const results = run(finder, reported(faceTurns(T_PERM), HOLDINGS[0]));
		expect(results[0]).toMatchObject({started: true, verdict: 'match'});
		expect(results[results.length - 1].completed).toBe(true);
	});

	describe('the next case goes on from how the last one left the cube in the hand', () => {
		const algorithm = (category: string, name: string) => {
			const entry = library[category].flatMap((subset) => subset.algorithms).find((a) => a.name === name);
			if (!entry) throw new Error(`${category} has no ${name}`);
			return entry.algorithm;
		};
		const F2L_1 = algorithm('F2L', 'F2L 1 - Front Right');
		const F2L_2 = algorithm('F2L', 'F2L 2 - Back Left'); // d' R' U R
		const F2L_13 = algorithm('F2L', 'F2L 13 - Front Right');
		const ENDS_WITH_M = algorithm('L6E-EOLR', 'Arrow (UF DF)');
		const ALSO_ENDS_WITH_M = algorithm('L6E-EOLR', 'Arrow (UF UR)');
		const name = ({topFace, frontFace}: Holding) => topFace + frontFace;

		/** Cases one after another; the hands never turn the cube on their own. */
		class Session {
			readonly finder = new FrontFinder<any>(ops);
			readonly hands = new Cube();
			results: FrontFinderResult[] = [];

			constructor(public chosen: Holding, from = SOLVED) {
				this.finder.setBaseline(from);
				this.takeAs(chosen);
			}

			takeAs({rotation}: Holding) {
				this.hands.identity();
				if (rotation) this.hands.move(rotation);
			}

			inHand() {
				const centers = this.hands.asString();
				return centers[4] + centers[22];
			}

			/** `seen`: how the gyroscope has it. */
			load(category: string, alg: string, seen: Holding | null = null) {
				this.finder.load(algTurns(alg) as string[], this.finder.nextHoldings(category, this.chosen, seen), new Cube());
				return name(this.finder.getHolding());
			}

			/** The case comes up and is done as written. */
			solve(category: string, alg: string) {
				const shown = this.load(category, alg);
				this.results = faceTurns(alg, this.hands).map((turn) => this.finder.push(turn) as FrontFinderResult);
				return shown;
			}

			clean() {
				return (
					!this.finder.hadMistakes() &&
					this.results.every((r) => r.verdict === 'match' || r.verdict === 'partial') &&
					!this.results.some((r) => r.frontChanged) &&
					this.results[this.results.length - 1].completed
				);
			}
		}

		it.each([
			['U', 'R'],
			['U', 'F'],
			['D', 'F'],
		] as [CubeFace, CubeFace][])('F2L 1 after F2L 2 (top %s, front %s), from a cube that is not on the case', (top, front) => {
			const session = new Session(holdingFor(top, front), statesAfter("R U2 F' L D B2 R' U F2".split(' ')));
			expect(session.solve('F2L', F2L_2)).toBe(top + front);
			expect(session.clean()).toBe(true);
			const left = session.inHand();
			expect(left).not.toBe(top + front);
			for (const alg of [F2L_1, F2L_13, F2L_1]) {
				const before = session.inHand();
				expect(session.solve('F2L', alg)).toBe(before);
				expect(session.clean()).toBe(true);
			}
		});

		it('two L6E cases that end with M', () => {
			const session = new Session(holdingFor('U', 'R'));
			session.solve('L6E-EOLR', ENDS_WITH_M);
			const left = session.inHand();
			expect(left[0]).not.toBe('U');
			expect(session.solve('L6E-EOLR', ALSO_ENDS_WITH_M)).toBe(left);
			expect(session.clean()).toBe(true);
			const next = session.inHand();
			expect(session.solve('L6E-EOLR', ENDS_WITH_M)).toBe(next);
			expect(session.clean()).toBe(true);
		});

		it("last layer after an algorithm with a y or a d: the front left in the hand", () => {
			for (const alg of [algorithm('OLLCP', 'OLLCP14 1'), algorithm('VHLS', 'VHLS 9'), "R U R' U' y R U R'"]) {
				const session = new Session(holdingFor('D', getDefaultFrontFace('D')));
				session.solve('ZBLL', alg);
				const left = session.inHand();
				expect(left).not.toBe(name(session.chosen));
				expect(session.solve('PLL', T_PERM)).toBe(left);
				expect(session.clean()).toBe(true);
				expect(session.solve('PLL', T_PERM)).toBe(left);
				expect(session.clean()).toBe(true);
			}
		});

		it('last layer after the top was turned away: the chosen top, from the front found before', () => {
			const chosen = holdingFor('U', 'F');
			const session = new Session(chosen);
			session.takeAs(holdingFor('U', 'L'));
			session.solve('PLL', T_PERM);
			expect(name(session.finder.getHolding())).toBe('UL');
			session.solve('ZBLL', "x R U R' U'");
			expect(session.inHand()[0]).not.toBe('U');
			expect(session.load('PLL', T_PERM)).toBe('UL');
		});

		describe('the front matters, and the member holds another one than chosen', () => {
			const [RED, GREEN, BLUE] = (['R', 'F', 'B'] as CubeFace[]).map((front) => holdingFor('U', front));
			const left = ({finder}: Session) => finder.getLeft() && name(finder.getLeft() as Holding);
			const heldAs = (holding: Holding, category: string, alg: string, seen = true) => {
				const session = new Session(RED);
				session.solve('F2L', F2L_1);
				session.takeAs(holding);
				session.load(category, alg);
				if (seen) session.finder.doubtFront();
				session.results = faceTurns(alg, session.hands).map((turn) => session.finder.push(turn) as FrontFinderResult);
				expect(session.finder.hadMistakes()).toBe(false);
				expect(session.results.filter((r) => r.verdict === 'wrong')).toHaveLength(seen ? 0 : 1);
				expect(session.results[session.results.length - 1].completed).toBe(true);
				return session;
			};

			it('the case counts, the next one is shown in the chosen holding again, every time', () => {
				const session = heldAs(GREEN, 'F2L', F2L_1);
				expect(name(session.finder.getHolding())).toBe('UF');
				for (let i = 0; i < 2; i++) {
					expect(session.solve('F2L', F2L_1)).toBe('UR');
					expect(left(session)).toBeNull();
					expect(name(session.finder.getHolding())).toBe('UF');
					expect(session.finder.hadMistakes()).toBe(false);
				}
				expect(session.load('PLL', T_PERM)).toBe('UF');
			});

			it('where nobody saw it, one turn is called wrong until the next one tells the front', () => {
				const session = heldAs(GREEN, 'F2L', F2L_1, false);
				expect(session.results.slice(0, 3).map((r) => r.verdict)).toEqual(['match', 'wrong', 'match']);
				expect(name(session.finder.getHolding())).toBe('UF');
			});

			it('the algorithm turned the cube: the next case goes on from there', () => {
				const session = new Session(RED);
				session.solve('F2L', F2L_2);
				const inHand = session.inHand();
				expect(inHand).not.toBe('UR');
				expect(session.load('F2L', F2L_1)).toBe(inHand);
				expect(left(session)).toBe(inHand);
			});

			it('both did: as chosen, and nothing to turn when that is how it was left', () => {
				const ends = [GREEN, BLUE, holdingFor('U', 'L')].map((holding) => {
					const session = heldAs(holding, 'F2L', F2L_2);
					const inHand = session.inHand();
					expect(session.load('F2L', F2L_1)).toBe('UR');
					expect(left(session)).toBe(inHand === 'UR' ? 'UR' : null);
					return inHand;
				});
				expect(ends).toContain('UR');
			});

			it('after a last layer case, which has no front of its own: as it was held there', () => {
				const session = heldAs(GREEN, 'PLL', T_PERM);
				expect(session.load('F2L', F2L_1)).toBe('UF');
				expect(left(session)).toBe('UF');
			});

			it('the gyroscope sees what no turn tells: turned in the hand after the case, or on the way', () => {
				const next = (category: string, alg: string, seen: Holding, nextCategory = 'F2L') => {
					const session = new Session(RED);
					session.solve(category, alg);
					return [session.load(nextCategory, F2L_1, seen), left(session)];
				};
				expect(next('F2L', F2L_1, RED)).toEqual(['UR', 'UR']);
				expect(next('F2L', F2L_1, GREEN)).toEqual(['UR', null]);
				// Turned back after an algorithm that turned it.
				expect(next('F2L', F2L_2, RED)).toEqual(['UR', 'UR']);
				expect(next('PLL', T_PERM, BLUE)).toEqual(['UB', 'UB']);
				expect(next('F2L', F2L_1, BLUE, 'PLL')).toEqual(['UB', 'UB']);
			});
		});

		it('a mixed set: F2L 2, PLL, L6E that ends with M, F2L 1', () => {
			for (const chosen of [holdingFor('U', 'R'), holdingFor('U', 'F'), holdingFor('D', 'R')]) {
				const session = new Session(chosen);
				for (const [category, alg] of [
					['F2L', F2L_2],
					['PLL', T_PERM],
					['L6E-EOLR', ENDS_WITH_M],
					['F2L', F2L_1],
				]) {
					const before = session.inHand();
					expect([category, session.solve(category, alg)]).toEqual([category, before]);
					expect([category, session.clean()]).toEqual([category, true]);
				}
			}
		});

		it("a set of one's own with odd notation: every case comes up and is followed", () => {
			const session = new Session(holdingFor('U', 'R'));
			for (const alg of ["R3 U2' (R U R') y", "Rw U Rw' U2' R3 U' R", "R U R U Rw U2' R3", 'R U R\'']) {
				const before = session.inHand();
				expect([alg, session.solve('F2L', alg)]).toEqual([alg, before]);
				expect([alg, session.clean()]).toEqual([alg, true]);
			}
			// One nobody can read: held as before it.
			const before = session.inHand();
			session.load('F2L', 'R U');
			(session.finder as any).algMoves = ['R4', 'y'];
			(session.finder as any).done = true;
			expect(session.load('F2L', 'R U')).toBe(before);
		});

		it('the front found on a last layer case is the first one of an F2L case', () => {
			const session = new Session(holdingFor('U', 'F'));
			session.takeAs(holdingFor('U', 'L'));
			session.solve('PLL', T_PERM);
			expect(session.solve('F2L', F2L_1)).toBe('UL');
			expect(session.clean()).toBe(true);
		});

		it('the cube turned back to the chosen holding is followed too, without a mistake', () => {
			const session = new Session(holdingFor('U', 'R'));
			session.solve('F2L', F2L_2);
			const left = session.inHand();
			session.takeAs(session.chosen);
			expect(session.solve('F2L', F2L_1)).toBe(left);
			expect(session.results[session.results.length - 1].completed).toBe(true);
			expect(session.finder.hadMistakes()).toBe(false);
			expect(name(session.finder.getHolding())).toBe('UR');
			// Known from here on.
			expect(session.solve('F2L', F2L_1)).toBe('UR');
		});

		it('a wrong first turn is an error at once, but where the cube may have been turned back', () => {
			const session = new Session(holdingFor('U', 'R'));
			const first = (turn: string, held: Holding) => session.finder.push(reported([turn], held)[0]);
			// Not known yet how the cube is held: F may be another front's right turn, D is nobody's.
			session.load('F2L', T_PERM);
			expect(first('F', session.chosen)).toMatchObject({verdict: 'partial', mistake: false});
			session.finder.reset(SOLVED);
			session.load('F2L', T_PERM);
			expect(first('D', session.chosen)).toMatchObject({verdict: 'wrong', mistake: true});

			session.finder.reset(SOLVED);
			session.solve('F2L', F2L_2);
			session.load('F2L', T_PERM);
			expect(first('R', session.chosen)).toMatchObject({verdict: 'partial', mistake: false});
			session.load('F2L', T_PERM);
			expect(first('U', session.finder.getHolding())).toMatchObject({verdict: 'wrong', mistake: true});

			// Done once as it was left: that is how it is held.
			session.solve('F2L', T_PERM);
			session.load('F2L', T_PERM);
			expect(first('R', session.chosen)).toMatchObject({verdict: 'wrong', mistake: true});
		});

		it('a case left undone: goes on from the moves that were made', () => {
			const session = new Session(holdingFor('U', 'R'));
			session.solve('F2L', F2L_2);
			const left = session.inHand();
			expect(session.load('F2L', F2L_1)).toBe(left);
			expect(session.load('F2L', F2L_1)).toBe(left); // nothing turned
			expect(session.load('L6E-EO', "M' U M")).toBe(left);
			expect(faceTurns("M'", new Cube())).toHaveLength(2);
			reported(faceTurns("M'"), session.finder.getHolding()).forEach((turn) => session.finder.push(turn));
			session.takeAs(session.finder.getHolding());
			faceTurns("M'", (session as any).hands);
			expect(session.load('L6E-EO', "M' U M")).toBe(session.inHand());
		});

		it('a last layer case nobody turned says nothing about the front', () => {
			const session = new Session(holdingFor('U', 'R'));
			expect(session.load('PLL', T_PERM)).toBe(`U${getDefaultFrontFace('U')}`);
			expect(session.load('F2L', F2L_1)).toBe('UR');
		});

		it('reset and another top or front in the settings forget it', () => {
			const session = new Session(holdingFor('U', 'R'));
			session.solve('F2L', F2L_2);
			session.finder.reset(SOLVED);
			expect(session.load('F2L', F2L_1)).toBe('UR');

			session.takeAs(session.chosen);
			session.solve('F2L', F2L_2);
			session.chosen = holdingFor('U', 'B');
			expect(session.load('F2L', F2L_1)).toBe('UB');

			session.takeAs(holdingFor('U', 'L'));
			session.solve('PLL', T_PERM);
			session.chosen = holdingFor('U', 'F');
			expect(session.load('PLL', T_PERM)).toBe(`U${getDefaultFrontFace('U')}`);
		});
	});

	it('at its start until a turn of the algorithm is done, again once a wrong one is taken back', () => {
		const finder = newFinder(T_PERM);
		expect(finder.isAtStart()).toBe(true);
		run(finder, reported(['L'], HOLDINGS[0]));
		expect(finder.isAtStart()).toBe(false);
		run(finder, reported(["L'"], HOLDINGS[0]));
		expect(finder.isAtStart()).toBe(true);
	});

	it('one holding never changes and shows errors at once', () => {
		const finder = newFinder("R U R' U'", [HOLDINGS[0]]);
		const [wrong] = run(finder, reported(['F'], HOLDINGS[0]));
		expect(wrong).toMatchObject({verdict: 'wrong', mistake: true, frontChanged: false});
	});

	describe('a case solved with another algorithm', () => {
		/** The case an algorithm solves, as the app hands it over. */
		const targetOf = (category: string, alg: string, subset = ''): CaseToSolve<any> => {
			const turns = algTurns(alg) as string[];
			const cube = new Cube();
			[...heldRotation(turns).turns, ...invertTurns(turns)].forEach((turn) => cube.move(toCubejsMove(turn)));
			return {state: Cube.fromString(cube.asString()), done: caseStep(category, subset)!};
		};
		const start = (category: string, alg: string, {subset = '', holdings = HOLDINGS, from = MIXED} = {}) => {
			const finder = new FrontFinder<any>(ops);
			finder.setBaseline(from);
			next(finder, category, alg, subset, holdings);
			return finder;
		};
		const next = (finder: FrontFinder<any>, category: string, alg: string, subset = '', holdings = HOLDINGS) =>
			finder.load(algTurns(alg) as string[], holdings, new Cube(), caseStep(category, subset) ? targetOf(category, alg, subset) : null);
		const completedAt = (results: FrontFinderResult[]) => results.findIndex((r) => r?.completed);

		const MIXED = statesAfter("R U2 F' L D B2 R' U F2".split(' '));
		// The same case, two algorithms (OLL 37, OLL 28, the first F2L case).
		const FISH = "F R U' R' U' R U R' F'";
		const FISH_OTHER = "F R' F' R U R U' R'";
		const SLICES = "r U R' U' M U R U' R'";
		const SLICES_OTHER = "M' U' M U2 M' U' M";
		const PAIR = "U R U' R'";
		const PAIR_OTHER = "R' F R F'";

		/** Listed as alternatives, but they solve no such case (OLLCP10 2, OH-CMLL H Columns). */
		const LIBRARY_MISTAKES = ["U' z U R U' R U R' U F' U' F R' U", "r' U2' R U' R' U' R U R' U r"];
		const library3x3 = Object.entries(library).flatMap(([category, subsets]) =>
			subsets
				.filter(({subset}) => category === 'PLL' || caseStep(category, subset))
				.flatMap(({subset, algorithms}) => algorithms.map((a) => ({category, subset, ...a})))
		);

		it('the drilled algorithm ends only with its own last turn, also when the step is done before it', () => {
			const failures: string[] = [];
			let before = 0;
			for (const {category, subset, name, algorithm} of library3x3) {
				const turns = faceTurns(algorithm);
				const finder = start(category, algorithm, {subset});
				const results = run(finder, reported(turns, HOLDINGS[2]));
				if (completedAt(results) !== turns.length - 1 || finder.hadMistakes()) failures.push(`${category} ${name}`);
				const cube = Cube.fromString(SOLVED);
				cube.move(turns[turns.length - 1]);
				if (caseStep(category, subset)?.(cube.asString())) before++;
			}
			expect(failures).toEqual([]);
			expect(before).toBeGreaterThan(0);
		});

		it('every other algorithm the library knows for a case completes it, without a mistake', () => {
			const failures: string[] = [];
			let tried = 0;
			for (const {category, subset, name, algorithm, alternatives = []} of library3x3) {
				for (const other of alternatives) {
					// ZBLS lists the other edge cases of the pair here, not other solutions.
					if (category === 'ZBLS' || LIBRARY_MISTAKES.includes(other)) continue;
					tried++;
					// Some are written for the case seen from another side, or with another first U turn.
					const angles = HOLDINGS.flatMap((held) => ['', 'U', 'U2', "U'"].map((u) => [held, u] as [Holding, string]));
					const solved = angles.some(([held, u]) => {
						const finder = start(category, algorithm, {subset});
						// A PLL can still want its last U turn.
						const after = category === 'PLL' ? ['U', 'U', 'U'] : [];
						const results = run(finder, reported([...(u ? faceTurns(u) : []), ...faceTurns(other), ...after], held));
						return completedAt(results) >= 0 && !finder.hadMistakes();
					});
					if (!solved) failures.push(`${category} ${name}: ${other}`);
				}
			}
			expect(tried).toBeGreaterThan(500);
			expect(failures).toEqual([]);
		});

		it.each([
			['OLL', FISH, FISH_OTHER],
			['F2L', PAIR, PAIR_OTHER],
			['PLL', T_PERM, INVERSE_T],
		])('%s: another algorithm completes on its last turn, from any cube, seen or hidden', (category, alg, other) => {
			for (const from of [SOLVED, MIXED]) {
				for (const masked of [false, true]) {
					const finder = start(category, alg, {holdings: [HOLDINGS[0]], from});
					const turns = faceTurns(other);
					const results = run(finder, reported(turns, HOLDINGS[0]), masked);
					expect(completedAt(results)).toBe(turns.length - 1);
					expect(finder.hadMistakes()).toBe(false);
					expect(results[turns.length - 1]).toMatchObject({bad: [], mistake: false});
					expect(finder.solvedOtherWay()).toBe(true);
				}
			}
		});

		it('a first turn taken back is back on the case, not solved', () => {
			for (const [category, alg] of [['OLL', FISH], ['F2L', PAIR], ['PLL', T_PERM]]) {
				for (const turn of ['R', 'U', 'F', 'L', 'D', 'B']) {
					const finder = start(category, alg, {from: SOLVED});
					const results = run(finder, [turn, `${turn}'`]);
					expect(completedAt(results)).toBe(-1);
					expect(finder.reportState(SOLVED).completed).toBe(false);
				}
			}
		});

		it('wrong turns count once the algorithm was picked up again, not when it never was', () => {
			const back = start('OLL', FISH);
			run(back, reported(['F', 'R', 'D', "D'", ...faceTurns(FISH).slice(2)], HOLDINGS[0]));
			expect(back.hadMistakes()).toBe(true);
			expect(back.solvedOtherWay()).toBe(false);
			const other = start('OLL', FISH);
			const results = run(other, reported(faceTurns(FISH_OTHER), HOLDINGS[0]));
			expect(results.some((r) => r.mistake)).toBe(true);
			expect(other.hadMistakes()).toBe(false);
		});

		it.each([
			['with a last U turn', `U ${T_PERM} U'`, `U ${INVERSE_T} U'`],
			['with a last U2', `${T_PERM} U2`, `${INVERSE_T} U2`],
			['with the same turns at the end', `${T_PERM} U ${FISH}`, `${INVERSE_T} U ${FISH}`],
		])('another algorithm that meets the drilled one near the end is no mistake (%s)', (_, alg, other) => {
			for (const held of HOLDINGS) {
				const finder = start('PLL', alg, {from: SOLVED});
				const results = run(finder, reported(faceTurns(other), held));
				expect(completedAt(results)).toBe(results.length - 1);
				expect(finder.hadMistakes()).toBe(false);
				expect(finder.solvedOtherWay()).toBe(true);
			}
		});

		it('a wrong turn put right on the algorithm is one, also at its end', () => {
			for (const slip of [['D', "D'"], ['R', "R'"]]) {
				const finder = start('PLL', `${T_PERM} U'`, {from: SOLVED});
				const results = run(finder, reported([...faceTurns(T_PERM), ...slip, "U'"], HOLDINGS[0]));
				expect(completedAt(results)).toBe(results.length - 1);
				expect(finder.hadMistakes()).toBe(true);
				expect(finder.solvedOtherWay()).toBe(false);
			}
		});

		it('it may have turned the cube in the hand: the first turn of the next case is not called wrong', () => {
			for (const [category, alg, other] of [
				['PLL', T_PERM, INVERSE_T],
				['OLL', FISH, FISH_OTHER],
			]) {
				const finder = start('PLL', T_PERM, {from: SOLVED});
				run(finder, reported(faceTurns(T_PERM), HOLDINGS[0])); // held for sure
				next(finder, category, alg);
				run(finder, reported(faceTurns(other), HOLDINGS[0]));
				expect(finder.solvedOtherWay()).toBe(true);
				next(finder, 'OLL', FISH);
				const results = run(finder, reported(faceTurns(FISH), HOLDINGS[2]));
				expect(results[0]).toMatchObject({verdict: 'partial', mistake: false});
				expect(completedAt(results)).toBe(results.length - 1);
				expect(finder.hadMistakes()).toBe(false);
			}
		});

		it.each([
			['the drilled algorithm', SLICES],
			['another one', SLICES_OTHER],
		])('a state reported between the two turns of an M changes nothing (%s)', (_, solution) => {
			const finder = start('OLL', SLICES);
			const turns = reported(faceTurns(solution), HOLDINGS[1]);
			const results = turns.map((turn, i) => {
				const result = finder.push(turn) as FrontFinderResult;
				if (!result.completed) expect(finder.reportState(statesAfter(turns.slice(0, i + 1), MIXED)).completed).toBe(false);
				return result;
			});
			expect(completedAt(results)).toBe(turns.length - 1);
			expect(finder.hadMistakes()).toBe(false);
		});

		it('a lost turn: the reported state tells that the case is solved', () => {
			const finder = start('OLL', FISH);
			const turns = reported(faceTurns(FISH_OTHER), HOLDINGS[0]);
			run(finder, turns.filter((_, i) => i !== 6));
			expect(finder.reportState(statesAfter(turns, MIXED))).toMatchObject({completed: true});
			expect(finder.hadMistakes()).toBe(false);
		});

		describe('how the cube is held for the next case', () => {
			// F2L 2 - Back Left leaves the cube turned (d'); the same pair without that, and turned by hand.
			const TURNS_CUBE = "d' R' U R";
			const LEAVES_IT = "B L' B' L";
			const chosen = holdingFor('U', 'R');
			const name = ({topFace, frontFace}: Holding) => topFace + frontFace;
			const turned = (alg: string, from: Holding) => {
				const hands = new Cube();
				if (from.rotation) hands.move(from.rotation);
				const turns = faceTurns(alg, hands);
				const centers = hands.asString();
				return {turns, holding: holdingFor(centers[4] as CubeFace, centers[22] as CubeFace)};
			};
			const load = (finder: FrontFinder<any>, alg: string, category = 'F2L') => {
				const holdings = finder.nextHoldings(category, chosen);
				next(finder, category, alg, '', holdings);
				return holdings.map(name);
			};
			const first = () => {
				const finder = new FrontFinder<any>(ops);
				finder.setBaseline(MIXED);
				expect(load(finder, TURNS_CUBE)).toEqual(['UR', 'UF', 'UB', 'UL']);
				return finder;
			};
			const drilledEnd = turned(TURNS_CUBE, chosen).holding;

			it('as it was: most other solutions leave it in the hand, the algorithm would have turned it', () => {
				const finder = first();
				run(finder, turned(LEAVES_IT, chosen).turns);
				expect(finder.solvedOtherWay()).toBe(true);
				expect(finder.getHeldNow()).toMatchObject({topFace: 'U', frontFace: 'R'});
				expect(name(drilledEnd)).not.toBe('UR');
				expect(load(finder, PAIR).slice(0, 2)).toEqual(['UR', name(drilledEnd)]);
				const results = run(finder, turned(PAIR, chosen).turns);
				expect(results.every((r) => r.verdict === 'match' && !r.frontChanged)).toBe(true);
				expect(completedAt(results)).toBe(results.length - 1);
			});

			it('or turned as the algorithm would have: found, without a mistake, and known from then on', () => {
				const finder = first();
				run(finder, turned(LEAVES_IT, chosen).turns);
				load(finder, PAIR);
				const results = run(finder, turned(PAIR, drilledEnd).turns);
				expect(completedAt(results)).toBe(results.length - 1);
				expect(finder.hadMistakes()).toBe(false);
				expect(finder.solvedOtherWay()).toBe(false);
				expect(name(finder.getHolding())).toBe(name(drilledEnd));
				expect(load(finder, PAIR).slice(0, 2)).toEqual([name(drilledEnd), 'UR']);
			});

			it('or turned any other way: every front is found, the first turn is not called wrong', () => {
				for (const front of ['F', 'L', 'B', 'R'] as CubeFace[]) {
					const finder = first();
					run(finder, turned(LEAVES_IT, chosen).turns);
					load(finder, PAIR);
					const held = holdingFor('U', front);
					const results = run(finder, turned(PAIR, held).turns);
					expect(results.some((r) => r.verdict === 'wrong')).toBe(false);
					expect(completedAt(results)).toBe(results.length - 1);
					expect(finder.hadMistakes()).toBe(false);
					expect(name(finder.getHolding())).toBe(name(held));
				}
			});

			it('or as the gyroscope has it: with another front than chosen, the next case is shown as chosen', () => {
				for (const front of ['R', 'F'] as CubeFace[]) {
					const finder = first();
					run(finder, turned(LEAVES_IT, chosen).turns);
					const [shown] = finder.nextHoldings('F2L', chosen, holdingFor('U', front));
					expect(name(shown)).toBe('UR');
					expect(finder.getLeft()?.frontFace).toBe(front === 'R' ? 'R' : undefined);
				}
			});

			it('the algorithm itself done says it for sure', () => {
				const finder = first();
				run(finder, turned(TURNS_CUBE, chosen).turns);
				expect(finder.solvedOtherWay()).toBe(false);
				expect(load(finder, PAIR).slice(0, 2)).toEqual([name(drilledEnd), 'UR']);
			});

			it('the holding of the settings stays one of them', () => {
				const finder = first();
				run(finder, turned(TURNS_CUBE, chosen).turns);
				load(finder, TURNS_CUBE);
				run(finder, turned(LEAVES_IT, drilledEnd).turns);
				expect(finder.solvedOtherWay()).toBe(true);
				const twice = turned(TURNS_CUBE, drilledEnd).holding;
				const holdings = load(finder, PAIR);
				expect(holdings.slice(0, 2)).toEqual([name(drilledEnd), name(twice)]);
				expect(holdings).toContain('UR');
			});

			it('last layer after it: the front it was held with comes first', () => {
				const finder = first();
				run(finder, turned(LEAVES_IT, chosen).turns);
				const fronts = load(finder, T_PERM, 'PLL');
				expect(fronts[0]).toBe('UR');
				expect(fronts).toHaveLength(4);
			});
		});

		describe('the turns after it', () => {
			const solvedOtherWay = () => {
				const finder = start('OLL', FISH);
				run(finder, reported(faceTurns(FISH_OTHER), HOLDINGS[0]));
				return finder;
			};
			const [U, R] = reported(['U', 'R'], HOLDINGS[0]);

			it('a U turn before the next case is loaded is not its start', () => {
				const finder = solvedOtherWay();
				expect(finder.push(U)).toBeNull();
				expect(next(finder, 'OLL', "F R U R' U' F'")).toBe(0);
				const results = run(finder, reported(faceTurns("F R U R' U' F'"), HOLDINGS[0]));
				expect(results[0]).toMatchObject({started: true, verdict: 'match'});
				expect(completedAt(results)).toBe(results.length - 1);
				expect(finder.hadMistakes()).toBe(false);
			});

			it('nor is one right after it was loaded, only before the first turn, only after a case solved another way', () => {
				const finder = solvedOtherWay();
				next(finder, 'OLL', FISH);
				expect(finder.endsLastCase(R)).toBe(false);
				expect(finder.endsLastCase(U)).toBe(true);
				finder.moveStart(U);
				const [first] = run(finder, reported(['F'], HOLDINGS[0]));
				expect(first).toMatchObject({started: true, verdict: 'match'});
				expect(finder.endsLastCase(U)).toBe(false);

				const drilled = start('OLL', FISH);
				run(drilled, reported(faceTurns(FISH), HOLDINGS[0]));
				next(drilled, 'OLL', FISH);
				expect(drilled.endsLastCase(U)).toBe(false);
			});

			it('a U turn that was the start after all: the case is still found solved', () => {
				const finder = solvedOtherWay();
				next(finder, 'F2L', PAIR);
				finder.moveStart(U);
				finder.setBaseline(statesAfter([...reported(faceTurns(FISH_OTHER), HOLDINGS[0]), U], MIXED));
				const results = run(finder, reported(faceTurns("R U' R'"), HOLDINGS[0]));
				expect(completedAt(results)).toBe(results.length - 1);
			});

			describe('one that was the first turn of the next case', () => {
				/** The U turns come right after the last solution: before the next case is loaded, or just after. */
				const goOn = (finder: FrontFinder<any>, category: string, alg: string, turns: string[], beforeLoad: number) => {
					turns.slice(0, beforeLoad).forEach((turn) => finder.push(turn));
					const own = next(finder, category, alg);
					const rest = own > 0 ? turns.slice(beforeLoad - own) : turns.slice(beforeLoad);
					while (finder.endsLastCase(rest[0])) finder.moveStart(rest.shift() as string);
					return run(finder, rest);
				};
				const CASES = [
					['PLL', `U ${T_PERM}`],
					['PLL', `U' ${T_PERM}`],
					['PLL', `U2 ${T_PERM}`],
					['OLL', `U ${FISH}`],
					['OLL', `U2 ${FISH}`],
					['F2L', PAIR],
				];

				it.each(CASES)('%s, %s: given back with the next turn', (category, alg) => {
					const turns = reported(faceTurns(alg), HOLDINGS[0]);
					const uTurns = turns.findIndex((turn) => turn[0] !== turns[0][0]);
					for (const extra of [0, 1]) {
						for (const beforeLoad of [0, 1, uTurns + extra + 1]) {
							const finder = solvedOtherWay();
							const results = goOn(finder, category, alg, [...Array(extra).fill(U), ...turns], beforeLoad);
							expect(results[0]).toMatchObject({started: true, verdict: 'match', bad: [], givenBack: uTurns});
							expect(results.slice(1).every((r) => r.givenBack === 0 && !r.started && !r.mistake)).toBe(true);
							expect(completedAt(results)).toBe(results.length - 1);
							expect(finder.hadMistakes()).toBe(false);
							expect(finder.solvedOtherWay()).toBe(false);
						}
					}
				});

				it('with another front than shown', () => {
					const finder = solvedOtherWay();
					const results = goOn(finder, 'PLL', `U ${T_PERM}`, reported(faceTurns(`U ${T_PERM}`), HOLDINGS[2]), 0);
					expect(results[0]).toMatchObject({started: true, givenBack: 1, mistake: false});
					expect(completedAt(results)).toBe(results.length - 1);
					expect(finder.getHolding()).toBe(HOLDINGS[2]);
					expect(finder.hadMistakes()).toBe(false);
				});

				it('half of a U2, the other half after a pause', () => {
					const finder = solvedOtherWay();
					next(finder, 'PLL', `U2 ${T_PERM}`);
					finder.moveStart(U);
					const results = run(finder, reported(faceTurns(`U ${T_PERM}`), HOLDINGS[0]));
					expect(results[0]).toMatchObject({started: true, partial: true, givenBack: 0});
					expect(results[1]).toMatchObject({started: false, verdict: 'match', givenBack: 1});
					expect(completedAt(results)).toBe(results.length - 1);
					expect(finder.hadMistakes()).toBe(false);
				});

				it('a wrong turn after it, taken back', () => {
					const finder = solvedOtherWay();
					next(finder, 'PLL', `U ${T_PERM}`);
					finder.moveStart(U);
					const results = run(finder, reported(faceTurns(`D D' ${T_PERM}`), HOLDINGS[0]));
					expect(results[2]).toMatchObject({givenBack: 1, bad: []});
					expect(completedAt(results)).toBe(results.length - 1);
					expect(finder.hadMistakes()).toBe(true);
				});

				it('not one that belongs to the last solution, nor for a wrong turn', () => {
					for (const alg of [T_PERM, `U ${T_PERM}`]) {
						const finder = solvedOtherWay();
						next(finder, 'PLL', alg);
						finder.moveStart(U);
						const results = run(finder, reported(faceTurns(alg), HOLDINGS[0]));
						expect(results.every((r) => r.givenBack === 0 && !r.mistake)).toBe(true);
						expect(completedAt(results)).toBe(results.length - 1);
					}
					const wrong = solvedOtherWay();
					next(wrong, 'PLL', `U ${T_PERM}`);
					wrong.moveStart(U);
					expect(run(wrong, reported(['D'], HOLDINGS[0]))[0]).toMatchObject({started: true, mistake: true, givenBack: 0});
				});

				it('PLL solved another way after it: done too, though it has no rule of its own', () => {
					for (const byReport of [false, true]) {
						const finder = solvedOtherWay();
						next(finder, 'PLL', `U ${T_PERM}`);
						finder.moveStart(U);
						const turns = reported(faceTurns(INVERSE_T), HOLDINGS[0]);
						const last = turns.pop() as string;
						expect(completedAt(run(finder, turns))).toBe(-1);
						if (!byReport) expect(finder.push(last)).toMatchObject({completed: true});
						else {
							const all = [...reported(faceTurns(FISH_OTHER), HOLDINGS[0]), U, ...turns, last];
							expect(finder.reportState(statesAfter(all, MIXED))).toMatchObject({completed: true});
						}
					}
				});
			});

			it('the same case again without a pause: its first turns are not lost', () => {
				const finder = solvedOtherWay();
				const turns = reported(faceTurns(FISH_OTHER), HOLDINGS[0]);
				finder.push(turns[0]);
				finder.push(turns[1]);
				expect(next(finder, 'OLL', FISH)).toBe(2);
				expect(completedAt(run(finder, turns))).toBe(turns.length - 1);
			});
		});
	});

	describe('a wrong turn is told by the side the hand turned', () => {
		const H_PERM = "M2 U' M2 U2 M2 U' M2";
		const HELD = HOLDINGS[0];
		const OPPOSITE = HOLDINGS.find(({frontFace}) => frontFace === HELD.side.B || HELD.side[frontFace] === 'B') as Holding;
		const made = (alg: string, held = HELD) => reported(faceTurns(alg), held);
		/** What is off the algorithm after these turns of the hand. */
		const off = (alg: string, turns: string, holdings = [HELD]) => run(newFinder(alg, holdings), made(turns)).pop()?.bad;

		it('after a slice, a wide turn or a rotation, which bring another colour on top', () => {
			expect(off(H_PERM, 'M2 U')).toEqual(['U']);
			expect(off("M2 U M U2 M' U M2", 'M2 U M F')).toEqual(['F']);
			expect(off("x R' U R' D2 R U' R' D2 R2 x'", 'x U')).toEqual(['U']);
			expect(off("r U R' U' r' F R F'", "r D'")).toEqual(["D'"]);
		});

		it('at every place of every OLL, PLL and F2L algorithm', () => {
			// Sides that are no part of the move that is due.
			const others: [RegExp, string[]][] = [
				[/^[RLrlM]/, ['U', "F'", 'D']],
				[/^[UDudE]/, ["R'", 'F', 'L']],
				[/^[FBfbS]/, ['U', 'R', "D'"]],
			];
			const failures: string[] = [];
			for (const {algorithm} of ['OLL', 'PLL', 'F2L'].flatMap((name) => library[name].flatMap((set) => set.algorithms))) {
				const moves = algTurns(algorithm) as string[];
				moves.forEach((move, i) => {
					for (const wrong of others.find(([due]) => due.test(move))?.[1] ?? []) {
						const turns = [...moves.slice(0, i), wrong].join(' ');
						const [turn, ...more] = off(algorithm, turns) as string[];
						// A turn that takes the one before back is not wrong yet.
						if (more.length > 0 || (turn && turn !== wrong)) failures.push(`${turns}: ${turn} ${more}`);
					}
				});
			}
			expect(failures).toEqual([]);
		});

		it('before the rotation the algorithm begins with was made, where the cube is seen to stand so', () => {
			const JA_PERM = "x R2 F R F' R U2 r' U r U2 x'";
			const seen = (alg: string, turns: string[], tops: (CubeFace | null)[]) => {
				const finder = newFinder(alg, [HELD]);
				return turns.map((turn, i) => finder.push(turn, false, tops[i])?.bad);
			};
			const [untipped, tipped] = [HELD.topFace, holdingAfter(HELD, ['x']).topFace];
			const turns = made('U D');
			expect(seen(JA_PERM, turns, [untipped, untipped])).toEqual([['U'], ['U', 'D']]);
			// The core's own turns are the same ones, the hand has them on other sides.
			for (const top of [tipped, null]) expect(seen(JA_PERM, turns, [top, top])).toEqual([['B'], ['B', 'F']]);
			// Tipped over since the first one: both as they are to be taken back now.
			expect(seen(JA_PERM, turns, [untipped, tipped])).toEqual([['U'], ['B', 'F']]);
			// Something of the algorithm is done, or it does not begin with a rotation that tips it.
			const later = made('x R2 U');
			expect(seen(JA_PERM, later, later.map(() => untipped)).pop()).toEqual(['U']);
			expect(seen("y R U R'", made('y F'), [untipped])).toEqual([['F']]);
		});

		it('a slice among the wrong turns turns it too, two sides turned by themselves do not', () => {
			expect(off(H_PERM, 'M2 F M U')?.slice(-1)).toEqual(['U']);
			expect(off(T_PERM, "D R L' U")).toEqual(['D', 'R', "L'", 'U']);
		});

		it('with the front the gyroscope saw, where the turns before fit both', () => {
			for (const seen of [null, OPPOSITE]) {
				const finder = newFinder(H_PERM);
				finder.doubtFront(seen);
				expect(run(finder, made('M2', OPPOSITE)).pop()).toMatchObject({bad: [], frontChanged: false});
				const wrong = finder.push(made('M2 R', OPPOSITE).pop() as string);
				expect(wrong).toMatchObject({bad: [seen ? 'R' : 'L'], frontChanged: !!seen});
			}
		});

		it('what it saw does not make a right turn with a third front wrong', () => {
			const finder = newFinder(T_PERM);
			const third = HOLDINGS.find((holding) => holding !== HELD && holding !== OPPOSITE) as Holding;
			finder.doubtFront(OPPOSITE);
			const results = run(finder, made(T_PERM, third));
			expect(results.some(({verdict, undecided}) => verdict === 'wrong' && !undecided)).toBe(false);
			expect(results[results.length - 1].completed).toBe(true);
			expect(finder.getHolding()).toBe(third);
			expect(finder.hadMistakes()).toBe(false);
		});
	});

	it('many slices: only after an algorithm like H, Z or U', () => {
		const slices = (alg: string) => {
			const finder = newFinder(alg);
			run(finder, reported(faceTurns(alg), HOLDINGS[0]));
			return finder.hadManySlices();
		};
		expect([Z_PERM, "M2 U M U2 M' U M2"].map(slices)).toEqual([true, true]);
		expect([T_PERM, "R U R' U' M' U R U' r'"].map(slices)).toEqual([false, false]);
	});

	it('ended by a report ahead of the last turns: the next case starts from what it told', () => {
		const finder = newFinder(Z_PERM);
		const turns = reported(faceTurns(Z_PERM), HOLDINGS[0]);
		run(finder, turns.slice(0, -2));
		const told = statesAfter(turns);
		expect(finder.reportState(told).completed).toBe(true);
		expect(finder.coreState()).toBe(told);
	});

	it('ignores turns before an algorithm is loaded, and a malformed report', () => {
		const finder = new FrontFinder<any>(ops);
		expect(finder.push('R')).toBeNull();
		expect(finder.setBaseline(SOLVED.slice(0, 8) + 'R' + SOLVED.slice(9))).toBe(false);
	});
});
