import {CubeModel} from '../../../components/timer/smart_cube/cube_view/render/cube_model';
import type {CubeFace} from '../../../components/trainer/types';
import {getAdjacentFaces, getDefaultFrontFace, getPuzzleType, getStickering, isLLCategory} from '../algorithm_engine';
import {algTurns, capLooksFromMask, caseTurns, heldLLPattern, heldRotation, invertTurns, type StickeringMaskData} from '../case_cube';
import type {CapLooks} from '../../../components/timer/smart_cube/cube_view/render/cube_renderer';
import {caseDrawing} from '../case_drawing';
import {holdingFor} from '../holding';
import {LL_FACELET_INDICES} from '../pattern_utils';
import {faceTurns} from '../__fixtures__/face_turns';
import {stickeringMask} from '../__fixtures__/stickering_masks';

/*
 * The case on the smart cube screen (TrainerSmartCube) must stand the way the tracker expects the
 * cube to be held: the chosen top and front, whatever cube rotation the algorithm leaves behind.
 * Checked on every 3x3 algorithm the library ships.
 */

jest.mock('../stickering_remap', () => ({
	getRemappedMask: async (name: string) => jest.requireActual('../__fixtures__/stickering_masks').stickeringMask(name),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const library = require('../../../../public/trainer/default-algs.json') as Record<
	string,
	{algorithms: {algorithm: string; alternatives?: string[]}[]}[]
>;

const main: [string, string][] = [];
const alternatives: [string, string][] = [];
for (const [category, subsets] of Object.entries(library)) {
	if (getPuzzleType(category) !== '3x3x3') continue;
	for (const subset of subsets) {
		for (const entry of subset.algorithms) {
			main.push([category, entry.algorithm]);
			for (const alternative of entry.alternatives || []) alternatives.push([category, alternative]);
		}
	}
}

const centersOf = (model: CubeModel) => {
	const facelets = model.getFacelets();
	return [...'URFDLB'].map((_, i) => facelets[i * 9 + 4]).join('');
};
const rotated = (rotation: string) => {
	const model = new CubeModel(3);
	rotation.split(' ').filter(Boolean).forEach((r) => model.applyMove(r));
	return model;
};
const isSolved = (model: CubeModel) => (model.getFacelets().match(/.{9}/g) || []).every((face) => new Set(face).size === 1);

async function failures(cases: [string, string][], top: CubeFace, chosenFront: CubeFace): Promise<string[]> {
	const out: string[] = [];
	for (const [category, algorithm] of cases) {
		const frontFace = isLLCategory(category) ? getDefaultFrontFace(top) : chosenFront;
		const held = rotated(holdingFor(top, frontFace).rotation);

		const drawing = await caseDrawing({category, algorithm, topFace: top, frontFace, held: true});
		const view = new CubeModel(3);
		drawing?.turns.forEach((turn) => view.applyMove(turn));
		const stands = centersOf(view) === centersOf(held);
		// The tracker's turns, drawn on the view as the solver makes them, solve the case on it.
		faceTurns(algorithm).forEach((turn) => view.applyMove(turn));
		if (!stands || !isSolved(view)) out.push(`${category}: ${algorithm}`);
	}
	return out;
}

describe('the case on the smart cube screen stands as the cube is held', () => {
	it('has algorithms that leave the cube turned to check', () => {
		expect(main.length).toBeGreaterThan(500);
		expect(main.filter(([, alg]) => /[xyzMESudlrfb]/.test(alg)).length).toBeGreaterThan(69);
	});

	it.each([
		['D', 'F'],
		['U', 'F'],
		['R', 'D'],
	] as [CubeFace, CubeFace][])('top %s, front %s: every main algorithm', async (top, front) => {
		expect(await failures(main, top, front)).toEqual([]);
	});

	it('every alternative', async () => {
		expect(await failures(alternatives, 'D', 'F')).toEqual([]);
	});

	/** The places whose pieces are not dimmed, with a look per side when `sides`. */
	const lit = (model: CubeModel, looks: CapLooks, sides = false) =>
		model.cubies
			.filter((cubie) => cubie.caps.length > 1 && cubie.caps.some((cap) => looks(cubie.home, cap.normal) !== 'dim'))
			.map(({pos, quat, home, caps}) => {
				if (!sides) return `${pos.x},${pos.y},${pos.z}`;
				const looked = caps.map((cap) => {
					const facing = cap.normal.clone().applyQuaternion(quat).round();
					return `${facing.x},${facing.y},${facing.z}=${looks(home, cap.normal)}`;
				});
				return `${pos.x},${pos.y},${pos.z}|${looked.sort().join('|')}`;
			})
			.sort()
			.join(' ');

	/** The algorithms that leave the cube turned: only they need the extra rotation. */
	const turned = [...main, ...alternatives].filter(([, alg]) => {
		const model = new CubeModel(3);
		invertTurns(algTurns(alg) as string[]).forEach((turn) => model.applyMove(turn));
		return centersOf(model) !== 'URFDLB';
	});

	it('greys the places the mask names, the same ones for every front', async () => {
		expect(turned).toHaveLength(133);
		// A library mistake (OLLCP10 2): it breaks into the first two layers, so no mask fits its case.
		const broken = "U' z U R U' R U R' U F' U' F R' U";
		const out: string[] = [];
		for (const [category, algorithm] of turned.filter(([, alg]) => alg !== broken)) {
			const mask = stickeringMask(getStickering(category)) as StickeringMaskData;
			const seen = new Set<string>();
			for (const frontFace of getAdjacentFaces('D')) {
				const drawing = await caseDrawing({category, algorithm, topFace: 'D', frontFace, held: true});
				const view = new CubeModel(3);
				drawing?.turns.forEach((turn) => view.applyMove(turn));
				const {rotation} = holdingFor('D', frontFace);
				if (lit(view, drawing?.looks as CapLooks) !== lit(rotated(rotation), capLooksFromMask(mask, rotation))) {
					out.push(`${category}: ${algorithm} (${frontFace})`);
				}
				seen.add(lit(view, drawing?.looks as CapLooks, true));
			}
			if (seen.size !== 1) out.push(`${category}: ${algorithm} (fronts differ)`);
		}
		expect(out).toEqual([]);
	});

	it('never has to guess which reading of the mask is right', () => {
		const ties = turned.filter(([, algorithm]) => heldRotation(algTurns(algorithm) as string[])?.tie);
		expect(ties).toEqual([]);
	});

	it('the 2D picture beside it shows the same case, for every front', async () => {
		const cases = main.filter(([category]) => isLLCategory(category));
		expect(cases.length).toBeGreaterThan(400);
		const out: string[] = [];
		for (const [i, [category, algorithm]] of [...cases, ...turned.filter((c) => isLLCategory(c[0]))].entries()) {
			const pattern = heldLLPattern(algorithm);
			// Every front for the algorithms that leave the cube turned, one after another for the rest.
			for (const frontFace of i < cases.length ? [getAdjacentFaces('D')[i % 4]] : getAdjacentFaces('D')) {
				const drawing = await caseDrawing({category, algorithm, topFace: 'D', frontFace, held: true});
				const view = new CubeModel(3);
				drawing?.turns.forEach((turn) => view.applyMove(turn));
				const facelets = view.getFacelets();
				const {side} = holdingFor('D', frontFace);
				if (LL_FACELET_INDICES.map((i) => side[facelets[i] as CubeFace]).join('') !== pattern) {
					out.push(`${category}: ${algorithm} (${frontFace})`);
				}
			}
		}
		expect(out).toEqual([]);
	});

	it('the 2D picture is the one of the pattern file, but for algorithms that leave the cube turned', () => {
		// eslint-disable-next-line @typescript-eslint/no-var-requires
		const file = require('../../../../public/trainer/ll-patterns.json') as Record<string, string>;
		const known = main.filter(([category, algorithm]) => isLLCategory(category) && file[algorithm]);
		const differs = known.filter(([, algorithm]) => heldLLPattern(algorithm) !== file[algorithm]);
		expect(known.length).toBeGreaterThan(400);
		expect(differs.length).toBeGreaterThan(0);
		expect(differs.filter((c) => !turned.includes(c))).toEqual([]);
	});

	it('leaves the case pictures as they are', async () => {
		for (const [category, algorithm] of turned) {
			const drawing = await caseDrawing({category, algorithm, topFace: 'D', frontFace: 'B'});
			expect(drawing?.turns).toEqual(caseTurns(algorithm, 'x2'));
		}
	});
});
