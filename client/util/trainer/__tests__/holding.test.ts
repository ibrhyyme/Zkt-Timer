import Cube from 'cubejs';
import * as THREE from 'three';
import {CORE_HOLDING, heldTurn, holdingFor, reholdFacelets} from '../holding';
import {SmartAlgTracker, CubeStateOps} from '../smart_alg_tracker';
import {getAdjacentFaces, getDefaultFrontFace} from '../algorithm_engine';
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

	it.each(HOLDINGS)('top %s, front %s: the gyro frame puts the chosen faces on top and in front', (top, front) => {
		const {quat} = holdingFor(top, front);
		expect(NORMAL[top].clone().applyQuaternion(quat).distanceTo(NORMAL.U)).toBeLessThan(1e-6);
		expect(NORMAL[front].clone().applyQuaternion(quat).distanceTo(NORMAL.F)).toBeLessThan(1e-6);
	});
});
