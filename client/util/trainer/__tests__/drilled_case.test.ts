import {readdirSync, readFileSync} from 'fs';
import {join} from 'path';
import {CubeModel} from '../../../components/timer/smart_cube/cube_view/render/cube_model';
import type {CheckedAlgorithm} from '../../../components/trainer/types';
import {buildRandomAUFAlg} from '../algorithm_engine';
import {algTurns} from '../case_cube';
import {caseDrawing} from '../case_drawing';
import {drillCase, drilledFor} from '../drilled_case';

/*
 * One draw of the random AUF for everything on the training screen.
 */

// cubing.js does not load here: a draw that is never the same twice.
jest.mock('../algorithm_engine', () => ({
	...jest.requireActual('../algorithm_engine'),
	ensureCubingReady: async () => undefined,
	buildRandomAUFAlg: jest.fn(),
}));
jest.mock('../pattern_utils', () => ({
	...jest.requireActual('../pattern_utils'),
	ensureKPuzzleReady: async () => undefined,
}));
jest.mock('../stickering_remap', () => ({getRemappedMask: async () => null}));

const draw = buildRandomAUFAlg as jest.Mock;
const AUFS = ['U', 'U2', "U'"];
beforeEach(() => {
	draw.mockReset();
	draw.mockImplementation((moves: string[], _category: string, random: boolean) =>
		random ? [AUFS[draw.mock.calls.length % 3], ...moves, AUFS[(draw.mock.calls.length + 1) % 3]] : moves
	);
});

const card = (algorithm = "(R U R' U') R' F R2 U' R' U' R U R' F'"): CheckedAlgorithm => ({
	algorithm,
	name: 'T perm',
	bestTime: null,
	category: 'PLL',
	subset: '',
});

const isSolved = (model: CubeModel) => (model.getFacelets().match(/.{9}/g) || []).every((face) => new Set(face).size === 1);

describe('drillCase', () => {
	it('draws once for a case that came up, and anew when it comes up again', async () => {
		const first = card();
		const drawn = await drillCase(first, true);
		expect(draw).toHaveBeenCalledTimes(1);
		expect(drilledFor(drawn, first)).toBe(drawn);

		// The same case again is a new object (ADVANCE_ALGORITHM): the old draw is not taken for it.
		const again = {...first};
		expect(drilledFor(drawn, again)).toBeNull();
		expect(drilledFor(null, again)).toBeNull();
		expect(drilledFor(drawn, null)).toBeNull();
		expect((await drillCase(again, true)).moves).not.toEqual(drawn.moves);
	});

	it('gives the plain moves without an AUF', async () => {
		expect((await drillCase(card("(R U Rw') U2'"), false)).moves).toEqual(['(R', 'U', "r')", "U2'"]);
	});

	it('writes a repeated group out', async () => {
		const moves = async (alg: string) => (await drillCase(card(alg), false)).moves.join(' ');
		expect(await moves("(R U)2 Rw U2' R3")).toBe("R U R U r U2' R3");
		expect(await moves("(r U R' U')3 (M' U)2'")).toBe("r U R' U' r U R' U' r U R' U' U' M U' M");
		// Not one the engine reads: as written, as before.
		expect(await moves('(R U)2 R4')).toBe('(R U)2 R4');
	});

	it('the pictures show the case the move list solves', async () => {
		const {moves} = await drillCase(card(), true);
		for (const front of ['F', 'B', 'L', 'R'] as const) {
			// The big cube and the small picture beside it: the same call, with the same moves.
			const drawing = await caseDrawing({category: 'PLL', algorithm: moves.join(' '), topFace: 'D', frontFace: front, held: true});
			const view = new CubeModel(3);
			drawing?.turns.forEach((turn) => view.applyMove(turn));
			expect(isSolved(view)).toBe(false);
			algTurns(moves.join(' '))?.forEach((turn) => view.applyMove(turn));
			expect(isSolved(view)).toBe(true);
		}
	});

	it('nothing else in the app draws an AUF', () => {
		const files = (dir: string): string[] =>
			readdirSync(dir, {withFileTypes: true}).flatMap((entry) => {
				const path = join(dir, entry.name);
				if (entry.isDirectory()) return entry.name === '__tests__' ? [] : files(path);
				return /\.tsx?$/.test(entry.name) ? [path] : [];
			});
		const client = join(__dirname, '../../..');
		const callers = [join(client, 'components/trainer'), join(client, 'util/trainer')]
			.flatMap(files)
			.filter((path) => readFileSync(path, 'utf8').includes('buildRandomAUFAlg('))
			.map((path) => path.split(/[\\/]/).pop());
		expect(callers.sort()).toEqual(['algorithm_engine.ts', 'drilled_case.ts']);
	});
});
