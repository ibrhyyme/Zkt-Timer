import {CubeModel} from '../../../components/timer/smart_cube/cube_view/render/cube_model';
import {algTurns, heldRotation, invertTurns} from '../case_cube';
import {caseStep} from '../case_step';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const library = require('../../../../public/trainer/default-algs.json') as Record<
	string,
	{subset: string; algorithms: {name: string; algorithm: string}[]}[]
>;

function stateAfter(turns: string[]): string {
	const model = new CubeModel(3);
	turns.forEach((turn) => model.applyMove(turn));
	return model.getFacelets();
}

/** The case an algorithm solves, centres home. */
function caseOf(algorithm: string): string {
	const turns = algTurns(algorithm) as string[];
	return stateAfter([...heldRotation(turns).turns, ...invertTurns(turns)]);
}

const SOLVED = stateAfter([]);

describe('caseStep', () => {
	const ruled = Object.entries(library).flatMap(([category, subsets]) =>
		subsets
			.filter(({subset}) => caseStep(category, subset))
			.map(({subset, algorithms}) => [category, subset, algorithms.map((a) => a.algorithm)] as [string, string, string[]])
	);

	it('has a rule for the categories that end before the cube is solved', () => {
		const categories = new Set(ruled.map(([category]) => category));
		for (const category of ['F2L', 'OLL', '2-Look OLL', 'COLL', 'OLLCP', 'CMLL', 'OH-CMLL', '2-Look CMLL', 'WVLS', 'VHLS', 'ZBLS']) {
			expect(categories).toContain(category);
		}
		// Not in the public library: the last slot with the top turned up (SV, VLS, CLS), or without (FRUF).
		const insert = caseOf("R U R'");
		for (const [category, like] of [['SV', 'OLL'], ['VLS', 'OLL'], ['CLS', 'OLL'], ['FRUF', 'F2L']]) {
			expect(caseStep(category, 'Default')).toBe(caseStep(like, 'Default'));
			expect(caseStep(category, 'Default')!(insert)).toBe(false);
		}
		for (const category of ['PLL', 'ZBLL', 'Advanced F2L', 'SBLS', 'L6E-EO', 'L6E-EOLR', 'custom']) expect(caseStep(category, 'Default')).toBeNull();
	});

	it('no case is done before it is started, every one is on the solved cube', () => {
		const out: string[] = [];
		for (const [category, subset, algorithms] of ruled) {
			const done = caseStep(category, subset)!;
			if (!done(SOLVED)) out.push(`${category}/${subset}: solved is not done`);
			for (const algorithm of algorithms) if (done(caseOf(algorithm))) out.push(`${category}/${subset}: ${algorithm}`);
		}
		expect(out).toEqual([]);
	});

	const after = (alg: string) => stateAfter(alg.split(' '));
	const T_PERM = "R U R' U' R' F R2 U' R' U' R U R' F'";

	it('asks only for what the step is about', () => {
		// The last layer left as it is: done for F2L, not for OLL.
		const sune = after("R U R' U R U2 R'");
		expect(caseStep('F2L', '')!(sune)).toBe(true);
		expect(caseStep('OLL', '')!(sune)).toBe(false);
		// Sune turns the corners only.
		expect(caseStep('ZBLS', '')!(sune)).toBe(true);
		expect(caseStep('2-Look OLL', 'Edges')!(sune)).toBe(true);
		expect(caseStep('2-Look OLL', 'Corners')!(sune)).toBe(false);
		// Everything up, pieces to swap: OLL is done, COLL and OLLCP are not.
		const tPerm = after(T_PERM);
		expect(caseStep('OLL', '')!(tPerm)).toBe(true);
		expect(caseStep('COLL', '')!(tPerm)).toBe(false);
		expect(caseStep('OLLCP', '')!(tPerm)).toBe(false);
		// Edges to swap (Ub perm): the corners stand right, with any last turn.
		for (const turn of ['', ' U', ' U2', " U'"]) {
			const uPerm = after(`R U R' U R' U' R2 U' R' U R' U R${turn}`);
			expect(caseStep('COLL', '')!(uPerm)).toBe(true);
			expect(caseStep('CMLL', '')!(uPerm)).toBe(true);
		}
	});

	it('a Roux case is done with the middle slice and the top edges still open', () => {
		const open = after("M U2 M'");
		expect(caseStep('CMLL', '')!(open)).toBe(true);
		expect(caseStep('F2L', '')!(open)).toBe(false);
	});

	it('a Roux case is done with the middle slice left turned, the blocks beside other centres', () => {
		// The cube reports M as R and L'.
		for (const slice of ["R L'", "R' L", 'R2 L2']) {
			expect(caseStep('CMLL', '')!(after(slice))).toBe(true);
			expect(caseStep('CMLL', '')!(after(`R U R' ${slice}`))).toBe(false);
			expect(caseStep('OLL', '')!(after(slice))).toBe(false);
		}
	});

	it('is not done with a pair out', () => {
		const pairOut = after("R U R'");
		for (const category of ['F2L', 'OLL', 'COLL', 'CMLL', 'VHLS']) expect(caseStep(category, '')!(pairOut)).toBe(false);
	});
});
