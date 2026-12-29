import Cube from 'cubejs';
import * as THREE from 'three';
import {
	CORE_HOLDING,
	heldTurn,
	holdingAfter,
	holdingFor,
	holdingsForCase,
	reholdFacelets,
	renamedTurn,
	sliceOf,
	startHoldings,
	tellsFront,
	tippedTo,
	type Holding,
} from '../holding';
import {faceTurns} from '../__fixtures__/face_turns';
import {SmartAlgTracker, CubeStateOps} from '../smart_alg_tracker';
import {getAdjacentFaces, getDefaultFrontFace, getPuzzleType} from '../algorithm_engine';
import {CubeModel} from '../../../components/timer/smart_cube/cube_view/render/cube_model';
import type {CubeFace} from '../../../components/trainer/types';

const FACES: CubeFace[] = ['U', 'R', 'F', 'D', 'L', 'B'];
const HOLDINGS = FACES.flatMap((top) => getAdjacentFaces(top).map((front) => [top, front] as [CubeFace, CubeFace]));
const NORMAL: Record<CubeFace, THREE.Vector3> = {
	R: new THREE.Vector3(1, 0, 0),
	L: new THREE.Vector3(-1, 0, 0),
	U: new THREE.Vector3(0, 1, 0),
	D: new THREE.Vector3(0, -1, 0),
	F: new THREE.Vector3(0, 0, 1),
	B: new THREE.Vector3(0, 0, -1),
};
const ALG = "R U R' U' F' U2 L D B' R2 D' L' F B2";

function stateAfter(turns: string[]): string {
	const cube = new Cube();
	turns.forEach((t) => cube.move(t));
	return cube.asString();
}

/** What the cube reports when the solver, holding it this way, turns these sides. */
function reported(alg: string, top: CubeFace, front: CubeFace): string[] {
	const {side} = holdingFor(top, front);
	return alg.split(' ').map((t) => FACES.find((f) => side[f] === t[0]) + t.slice(1));
}

const ops: CubeStateOps<any> = {
	apply: (state, move) => {
		const next = state.clone();
		next.move(move);
		return next;
	},
	normalize: (state) => state,
	same: (a, b) => a.asString() === b.asString(),
};

describe('holding', () => {
	it('knows all 24 ways to hold the cube', () => {
		expect(HOLDINGS).toHaveLength(24);
		for (const [top, front] of HOLDINGS) {
			const {side} = holdingFor(top, front);
			expect([side[top], side[front]]).toEqual(['U', 'F']);
			expect(new Set(Object.values(side)).size).toBe(6);
		}
	});

	it('yellow on top: the yellow layer is U and the white one D', () => {
		const yellowTop = holdingFor('D', getDefaultFrontFace('D'));
		expect(heldTurn('D', yellowTop)).toBe('U');
		expect(heldTurn("U'", yellowTop)).toBe("D'");
		expect(heldTurn('R2', yellowTop)).toBe('R2');
	});

	it('white on top, green in front changes nothing', () => {
		expect(ALG.split(' ').map((t) => heldTurn(t, CORE_HOLDING)).join(' ')).toBe(ALG);
		const state = stateAfter(ALG.split(' '));
		expect(reholdFacelets(state, CORE_HOLDING, CORE_HOLDING)).toBe(state);
	});

	it('leaves a report no cube can have as it is, though it has nine of each colour', () => {
		const solved = stateAfter([]);
		// The U sticker of the UFR corner and an R sticker of another corner swapped.
		const broken = solved.slice(0, 8) + 'R' + solved.slice(9, 17) + 'U' + solved.slice(18);
		expect(reholdFacelets(broken, CORE_HOLDING, holdingFor('D', 'B'))).toBe(broken);
	});

	it.each(HOLDINGS)('top %s, front %s: turns and state reports agree', (top, front) => {
		const holding = holdingFor(top, front);
		const turns = ALG.split(' ');
		const held = reholdFacelets(stateAfter(turns), CORE_HOLDING, holding);
		expect(held).toBe(stateAfter(turns.map((t) => heldTurn(t, holding))));
		expect(reholdFacelets(held, holding, CORE_HOLDING)).toBe(stateAfter(turns));
	});

	it.each(HOLDINGS)('top %s, front %s: an algorithm turned that way completes without a mistake', (top, front) => {
		const holding = holdingFor(top, front);
		const tracker = new SmartAlgTracker<any>(ops);
		tracker.load(ALG.split(' '), new Cube());
		const results = reported(ALG, top, front).map((t) => tracker.push(heldTurn(t, holding)));
		expect(results.every((r) => r && !r.mistake)).toBe(true);
		expect(results[results.length - 1]?.completed).toBe(true);
	});

	it.each(HOLDINGS)('top %s, front %s: the 3D cube shows the reported layer turning', (top, front) => {
		const holding = holdingFor(top, front);
		for (const face of FACES) {
			const view = new CubeModel(3);
			holding.rotation.split(' ').filter(Boolean).forEach((r) => view.applyMove(r));
			const before = view.cubies.map((c) => c.pos.clone());
			view.applyMove(heldTurn(face, holding));
			const moved = view.cubies.filter((c, i) => !c.pos.equals(before[i]));
			expect(moved).toHaveLength(8);
			// Homes are core places: every moved piece belongs to the face the cube reported.
			expect(moved.every((c) => c.home.dot(NORMAL[face]) === 1)).toBe(true);
		}
	});

	const names = (holdings: Holding[]) => holdings.map(({topFace, frontFace}) => topFace + frontFace);

	it.each(HOLDINGS)('top %s, front %s: known after cube rotations, wide and slice turns', (top, front) => {
		for (const alg of ["y", "x' y2", "r U R' U R U2 r'", "M' U M U2 M'", "(d R' U') R2 (z' S E2)", "R U2' f' l2 b u", "R U R'"]) {
			const hands = new Cube();
			const {rotation} = holdingFor(top, front);
			if (rotation) hands.move(rotation);
			faceTurns(alg, hands);
			const centers = hands.asString();
			expect(names([holdingAfter(holdingFor(top, front), alg.split(' '))])).toEqual([centers[4] + centers[22]]);
		}
	});

	it('known after every algorithm of the library, alternatives included', () => {
		// eslint-disable-next-line @typescript-eslint/no-var-requires
		const library = require('../../../../public/trainer/default-algs.json') as Record<
			string,
			{algorithms: {algorithm: string; alternatives?: string[]}[]}[]
		>;
		const algorithms = Object.entries(library)
			.filter(([category]) => getPuzzleType(category) === '3x3x3')
			.flatMap(([, subsets]) => subsets.flatMap((subset) => subset.algorithms))
			.flatMap(({algorithm, alternatives = []}) => [algorithm, ...alternatives]);
		expect(algorithms.some((alg) => alg.includes('R3'))).toBe(true);
		const wrong = algorithms.filter((alg) => {
			const hands = new Cube();
			faceTurns(alg, hands);
			const centers = hands.asString();
			return names([holdingAfter(CORE_HOLDING, alg.split(/\s+/))])[0] !== centers[4] + centers[22];
		});
		expect(wrong).toEqual([]);
	});

	it('odd notation from a set of one\'s own is read, or leaves the holding as it was', () => {
		const from = holdingFor('U', 'F');
		const after = (alg: string) => names([holdingAfter(from, alg.split(/\s+/))])[0];
		expect(after("R3 U2' R U")).toBe('UF');
		expect(after("Rw R'")).toBe(after("r R'"));
		expect(after("Rw R'")).toBe(after("x"));
		expect(after("x3")).toBe(after("x'"));
		expect(after("y2' R")).toBe('UB');
		for (const unread of ['R4 y', 'y [R, U]', "y (R U", '', '?']) expect(() => after(unread)).not.toThrow();
		expect(after('R4 y')).toBe('UF');
		expect(after('y [R, U]')).toBe('UF');
	});

	it('an algorithm that begins with cube rotations: before them or after them', () => {
		const starts = (alg: string, from = 'DB') =>
			names(startHoldings(holdingFor(from[0] as CubeFace, from[1] as CubeFace), alg.split(' ')));
		expect(starts("R U R' U'")).toEqual(['DB']);
		expect(starts("U x R2' D2")).toEqual(['DB']);
		expect(starts("x R2' D2 (R U R') D2 (R U' R) x'")).toEqual(['DB', 'BU']);
		expect(starts("(y' R U) R'")).toEqual(['DB', 'DL']);
		expect(starts("x y R")).toHaveLength(2);
	});

	it('tipped over to another top: the shortest way, the front stays where it can', () => {
		const from = holdingFor('D', 'B');
		for (const top of 'URFDLB'.split('') as CubeFace[]) {
			const tipped = tippedTo(from, top);
			expect(tipped.topFace).toBe(top);
			const angle = Math.round((tipped.quat.angleTo(from.quat) * 180) / Math.PI);
			expect(angle).toBe(top === 'D' ? 0 : top === 'U' ? 180 : 90);
			if (!'BF'.includes(top)) expect(tipped.frontFace).toBe('B');
		}
	});

	describe('the holdings a case may be done with', () => {
		const chosen = holdingFor('U', 'R');

		it('F2L and L6E, not known how the cube is held: any front with the chosen top, the chosen one first', () => {
			for (const category of ['F2L', 'L6E-EO']) {
				expect(names(holdingsForCase(category, chosen, [], null))).toEqual(['UR', 'UF', 'UB', 'UL']);
				expect(names(holdingsForCase(category, chosen, [], holdingFor('U', 'L')))[0]).toBe('UR');
			}
		});

		it('F2L and L6E: as left in the hand first, then as chosen, then with any other front', () => {
			for (const category of ['F2L', 'L6E-EO']) {
				const holdings = (left: Holding[]) => names(holdingsForCase(category, chosen, left, null));
				expect(holdings([chosen])).toEqual(['UR', 'UF', 'UB', 'UL']);
				expect(holdings([holdingFor('B', 'U')])).toEqual(['BU', 'UR', 'UF', 'UB', 'UL']);
				expect(holdings([holdingFor('U', 'B'), holdingFor('B', 'U')])).toEqual(['UB', 'BU', 'UR', 'UF', 'UL']);
				expect(holdings([chosen, holdingFor('B', 'U')])).toEqual(['UR', 'BU', 'UF', 'UB', 'UL']);
			}
		});

		it('last layer: the chosen top with every front, the one left in the hand first', () => {
			expect(names(holdingsForCase('PLL', chosen, [], null))[0]).toBe(`U${getDefaultFrontFace('U')}`);
			const left = names(holdingsForCase('PLL', chosen, [holdingFor('U', 'B')], holdingFor('U', 'L')));
			expect(left[0]).toBe('UB');
			expect([...left].sort()).toEqual(['UB', 'UF', 'UL', 'UR']);
		});

		it('last layer after the top was turned away: the chosen top, from the front found before', () => {
			expect(names(holdingsForCase('PLL', chosen, [holdingFor('F', 'D')], null))[0]).toBe(`U${getDefaultFrontFace('U')}`);
			expect(names(holdingsForCase('PLL', chosen, [holdingFor('F', 'D')], holdingFor('U', 'L')))[0]).toBe('UL');
			// Another top was chosen since.
			expect(names(holdingsForCase('PLL', chosen, [holdingFor('F', 'D')], holdingFor('D', 'L')))[0]).toBe(
				`U${getDefaultFrontFace('U')}`
			);
		});
	});

	it('a slice is told from its two sides in any order, and turns the sides the way it does in the hand', () => {
		for (const slice of ['M', "M'", 'E', "E'", 'S', "S'"]) {
			expect(sliceOf(faceTurns(slice))).toBe(slice);
			expect(sliceOf(faceTurns(slice).reverse())).toBe(slice);
			const [reported] = faceTurns(`${slice} U`).slice(2);
			expect(renamedTurn(reported, CORE_HOLDING, holdingAfter(CORE_HOLDING, [slice]))).toBe('U');
		}
		for (const pair of ['R L', "R' L'", "R U'", 'R', "U D'2"]) expect(sliceOf(pair.split(' '))).toBeUndefined();
	});

	it('moves of the front and of the side tell which face was in front, those of one alone do not', () => {
		for (const alg of ["R U R' U' R' F R2 U' R'", "S R S'", "r U R' f"]) expect(tellsFront(alg.split(' '))).toBe(true);
		for (const alg of ["U' L U L'", "F' U' F", "(R U R')", "d' R' U R"]) expect(tellsFront(alg.split(' '))).toBe(false);
	});

	it.each(HOLDINGS)('top %s, front %s: the gyro frame puts the chosen faces on top and in front', (top, front) => {
		const {quat} = holdingFor(top, front);
		expect(NORMAL[top].clone().applyQuaternion(quat).distanceTo(NORMAL.U)).toBeLessThan(1e-6);
		expect(NORMAL[front].clone().applyQuaternion(quat).distanceTo(NORMAL.F)).toBeLessThan(1e-6);
	});
});
