import Cube from 'cubejs';
import type {CheckedAlgorithm} from '../../../components/trainer/types';
import {algToId} from '../algorithm_engine';
import {algTurns, invertTurns} from '../case_cube';
import {caseScramble} from '../case_scramble';
import {drillCase} from '../drilled_case';

/*
 * The scramble shown for a case sets up the very case its moves solve, however the algorithm is
 * written. The solver is the app's; cubing.js, which does not load here, is played by cubejs.
 */

const cubejsMoves = (alg: string) =>
	(algTurns(alg) as string[]).flatMap((turn) => Array(Number(/[23]/.exec(turn)?.[0] ?? 1)).fill(turn.replace(/\d/, '')));

class Pattern {
	constructor(readonly cube: any = new Cube()) {}
	get patternData() {
		return {CENTERS: {pieces: this.cube.center}};
	}
	applyAlg(alg: string) {
		const next = this.cube.clone();
		cubejsMoves(alg).forEach((move) => next.move(move));
		return new Pattern(next);
	}
	applyTransformation(other: Pattern) {
		const next = this.cube.clone();
		next.multiply(other.cube);
		return new Pattern(next);
	}
	invert() {
		const next: any = new Cube();
		for (const [pieces, twist, order] of [['cp', 'co', 3], ['ep', 'eo', 2]] as [string, string, number][]) {
			this.cube[pieces].forEach((from: number, to: number) => {
				next[pieces][from] = to;
				next[twist][from] = (order - this.cube[twist][to]) % order;
			});
		}
		return new Pattern(next);
	}
	experimentalToTransformation = () => this;
	toKPattern = () => this;
}

jest.mock('../algorithm_engine', () => ({
	...jest.requireActual('../algorithm_engine'),
	ensureCubingReady: async () => undefined,
	computeSetupInverse: async (alg: string) => invertTurns(algTurns(alg) as string[]).join(' '),
	buildRandomAUFAlg: (moves: string[], _category: string, random: boolean) => (random ? ['U', ...moves, 'U2'] : moves),
}));
jest.mock('../pattern_utils', () => ({
	...jest.requireActual('../pattern_utils'),
	ensureKPuzzleReady: async () => undefined,
	getKPuzzle: () => ({defaultPattern: () => new Pattern()}),
	patternToGANFacelets: (pattern: Pattern) => pattern.cube.asString(),
}));

const card = (algorithm: string): CheckedAlgorithm => ({algorithm, name: '', bestTime: null, category: 'PLL', subset: ''});

const solves = (scramble: string, alg: string) => {
	const {cube} = new Pattern().applyAlg(scramble).applyAlg(alg);
	return (cube.asString().match(/.{9}/g) as string[]).every((face) => new Set(face).size === 1);
};

describe('caseScramble', () => {
	it.each([
		"(R U R' U') R' F R2 U' R' U' R U R' F'",
		'(R U)2 Rw U2\' R3',
		"(r U R' U')3 y (M' U)2'",
	])('%s: the scramble, the moves on the screen and the written algorithm are one case', async (written) => {
		for (const random of [false, true]) {
			const picked = card(written);
			const {card: drilled, moves} = await drillCase(picked, random);
			// Standard mode shows these moves and asks for the scramble of the same text (TrainingArea).
			const scramble = (await caseScramble(moves.join(' '))) as string;
			expect(scramble).toMatch(/^[URFDLB]/);
			expect(solves(scramble, moves.join(' '))).toBe(true);
			expect(solves(scramble, random ? `U ${written} U2` : written)).toBe(true);
			expect(solves('', moves.join(' '))).toBe(false);
			// Times and the learning mark are kept under the algorithm as the card has it.
			expect(drilled).toBe(picked);
			expect(algToId(drilled.algorithm)).toBe(algToId(written));
		}
	});
});
