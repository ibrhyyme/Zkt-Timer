import type {CapLooks} from '../../../components/timer/smart_cube/cube_view/render/cube_renderer';
import type {CubeFace} from '../../../components/trainer/types';
import {getAdjacentFaces, getPuzzleType, isLLCategory} from '../algorithm_engine';
import {modelAfter} from '../case_cube';
import {caseDrawing} from '../case_drawing';
import {lastLayerPicture, threeFacePicture} from '../case_picture';
import {holdingFor} from '../holding';

/*
 * The flat picture stands in the 3D cube's place: it shows the case as that one does, for every way of holding
 * the cube. Checked on the public library.
 */

jest.mock('../stickering_remap', () => ({
	getRemappedMask: async (name: string) => jest.requireActual('../__fixtures__/stickering_masks').stickeringMask(name),
}));

/* eslint-disable @typescript-eslint/no-var-requires */
const library = require('../../../../public/trainer/default-algs.json') as Record<string, {algorithms: {algorithm: string}[]}[]>;
const patternFile = require('../../../../public/trainer/ll-patterns.json') as Record<string, string>;
/* eslint-enable @typescript-eslint/no-var-requires */

const cases = Object.entries(library)
	.filter(([category]) => getPuzzleType(category) === '3x3x3')
	.flatMap(([category, subsets]) => subsets.flatMap((s) => s.algorithms.map((a): [string, string] => [category, a.algorithm])));

async function pictureOf([category, algorithm]: [string, string], topFace: CubeFace, frontFace: CubeFace) {
	const drawing = await caseDrawing({category, algorithm, topFace, frontFace, held: true});
	return lastLayerPicture(drawing!.turns, holdingFor(topFace, frontFace));
}

describe('the last layer from above', () => {
	const lastLayer = cases.filter(([category]) => isLLCategory(category));
	/** Leaves the cube turned: the pattern file has it standing another way than the cube is held. */
	const turnsCube = ([, algorithm]: [string, string]) => {
		const facelets = modelAfter(algorithm.replace(/[()]/g, '').split(' ').filter(Boolean)).getFacelets();
		return [...'URFDLB'].some((face, i) => facelets[i * 9 + 4] !== face);
	};

	it('is the picture of the case lists', async () => {
		const known = lastLayer.filter((c) => patternFile[c[1]] && !turnsCube(c));
		expect(known.length).toBeGreaterThan(400);
		for (const c of known) expect([c, await pictureOf(c, 'U', 'F')]).toEqual([c, patternFile[c[1]]]);
	});

	it('is the same case with every colour on top and in front, one that turns the cube too', async () => {
		const turning = lastLayer.filter(turnsCube);
		expect(turning.length).toBeGreaterThan(20);
		for (const c of [...lastLayer.slice(0, 60), ...turning]) {
			const picture = await pictureOf(c, 'U', 'F');
			for (const front of getAdjacentFaces('D')) expect([c, await pictureOf(c, 'D', front)]).toEqual([c, picture]);
		}
	});
});

describe('three faces in one drawing', () => {
	// Seen from the front right: columns of the top from the back, of the sides from above.
	it('has top, front and right, each column by column', () => {
		expect(threeFacePicture([], null)).toBe('U'.repeat(9) + 'F'.repeat(9) + 'R'.repeat(9));
		expect(threeFacePicture(['R'], null)).toBe('UUUUUUFFF' + 'FFFFFFDDD' + 'R'.repeat(9));
		expect(threeFacePicture(['U'], null)).toBe('U'.repeat(9) + 'RFFRFFRFF' + 'BRRBRRBRR');
	});

	it('has top, back and left from behind', () => {
		expect(threeFacePicture([], null, true)).toBe('U'.repeat(9) + 'B'.repeat(9) + 'L'.repeat(9));
		// The left side, on the right from there.
		expect(threeFacePicture(['L'], null, true)).toBe('UUUUUUBBB' + 'BBBBBBDDD' + 'L'.repeat(9));
	});

	it('is in the colours the cube is held with', () => {
		expect(threeFacePicture(holdingFor('D', 'F').rotation.split(' '), null)).toBe('D'.repeat(9) + 'F'.repeat(9) + 'L'.repeat(9));
	});

	it('writes dimmed stickers small and leaves out what does not matter, wherever the turns take them', () => {
		const looks: CapLooks = (_, normal) => (normal.z > 0.5 ? 'dim' : normal.x > 0.5 ? 'ignored' : 'regular');
		expect(threeFacePicture([], looks)).toBe('U'.repeat(9) + 'f'.repeat(9) + 'X'.repeat(9));
		expect(threeFacePicture(['y'], looks)).toBe('U'.repeat(9) + 'X'.repeat(9) + 'B'.repeat(9));
		expect(threeFacePicture(['U'], looks)).toBe('U'.repeat(9) + 'XffXffXff' + 'BXXBXXBXX');
	});
});
