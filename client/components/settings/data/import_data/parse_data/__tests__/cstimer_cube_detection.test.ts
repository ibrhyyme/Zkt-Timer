import '../../../../../../../shared/scramble/index';
import { generateScramble } from '../../../../../../../shared/scramble/registry';
import { parseCsTimerData } from '../cstimer';
import { parseLastCubeXData } from '../lastcubex';
import { parseTwistyTimerData } from '../twistytimer';
import { detectCubeFromScramble, LAST_LAYER } from '../detect-cube-from-scramble';
import { IImportDataContext } from '../../ImportData';

const CTX = {} as IImportDataContext;

// Scrambles below were written by csTimer's own generators, trailing spaces included.
const TWO_9 = "R U R2 F R U2 F U2 R";
const TWO_9B = "F2 R2 F U' F R' F2 R2 U";
const TWO_10 = "R U2 F R2 U F2 R U2 F2 R";
const TWO_11 = "R U2 F R2 U F2 R U2 F2 R U2";
const SKEWB_8 = "U' L' R' B L' B R' U'";
const SKEWB_9 = "R' B' U' R' L U R B L'";
const SKEWB_10 = "R L' U R U' R' B' L B L";
const THREE = "U2 L' B2 R2 B F2 D2 B L2 F' U2 L2 D2 L U L2 B' L2 D2 B' ";
const THREE_BLD = "F2 U2 F2 U' R2 B2 U' F2 L2 U R' U F2 U2 B' U2 L' B2 F' D' Rw Uw2";
const PYRAM = "R' U' R' U R' U' R L' U' b u";
const PYRAM_NO_TIPS = "U' L' B U L' U L R' U'";
const SQ1 = " (3,5)/ (4,-5)/ (5,-4)/ (0,-3)/ (-3,0)/ (3,-2)`/` (-3,0)/ (-3,0)/ (0,-3)/ (2,0)/";
const FIVE =
	"Fw' F' R Fw2 D' R' Fw L D L2 Dw' Uw' Bw' D' R' U F Dw' U' D' Bw' Rw2 B' Uw' R2 D Bw Uw2 Fw2 B Lw2 U' L' Uw' R D Uw Dw L' Uw Rw' Uw' Bw Rw2 Fw Rw' Uw' Bw' Dw' L Lw B2 D R2 U B2 Bw Rw2 D Rw'";
const SIX =
	"Uw L2 Rw 3Rw Lw' B' Rw2 3Fw' Dw' Lw2 Bw' Uw2 U' Rw' R Bw' L Rw2 D' Dw2 Fw Uw' Rw2 F2 Rw R' U' Rw2 3Fw Lw Dw Lw' B' D' 3Rw2 3Fw2 L2 Bw' 3Fw Rw2 Fw2 Bw R2 B' U' R 3Uw B' 3Uw 3Rw 3Fw2 3Uw2 F D' Dw2 Lw2 Bw2 R2 Rw' 3Rw2 Bw D' 3Uw' F2 Fw' Lw 3Fw Dw Uw2 Bw2 3Rw Lw2 Bw' Uw' D' R U' Uw2 L R2";
const CLOCK = 'UR1+ DR4- DL0+ UL2+ U2- R6+ D6+ L3- ALL5- y2 U5+ R1- D1+ L6+ ALL4+';

/** A csTimer export: one session per [scrType, scrambles] entry. */
function exportFile(...sessions: [string | null, string[]][]): string {
	const out: Record<string, unknown> = {};
	const sessionData: Record<string, unknown> = {};
	sessions.forEach(([scrType, scrambles], i) => {
		out[`session${i + 1}`] = scrambles.map((s, n) => [[0, 5000 + n], s, '', 1764586400 + n]);
		sessionData[i + 1] = { name: i + 1, opt: scrType ? { scrType } : {}, rank: i + 1 };
	});
	return JSON.stringify({ ...out, properties: { sessionData: JSON.stringify(sessionData) } });
}

function importedAs(scrType: string | null, scrambles: string[]): string[] {
	return parseCsTimerData(exportFile([scrType, scrambles]), CTX).solves.map((s) => `${s.cube_type}/${s.scramble_subset}`);
}

describe('Twisty Timer import: cube of a file whose name does not say it', () => {
	it.each([
		['222', TWO_9],
		['222', TWO_11],
		['333', THREE.trim()],
		['skewb', SKEWB_9],
		['555', FIVE],
		['666', SIX],
	])('%s', (cube, scramble) => {
		const data = parseTwistyTimerData(`"12.34";"${scramble}";"2026-12-01T10:00:00.000+03:00"`, CTX);
		expect(data.solves.map((s) => `${s.cube_type}/${s.scramble_subset}`)).toEqual([`wca/${cube}`]);
	});
});

describe('a file that does not name its cube', () => {
	const PLL = "U' L2 D' R2 F2 D' F2 U F2 U' L R' D2 L R'";
	const SHORT_PLL = "R2 U F2 R2 F2 U2 F2 R2 F2 U R2";
	const twisty = (scrambles: string[]) =>
		parseTwistyTimerData(scrambles.map((s) => `"12.34";"${s}";"2026-12-01T10:00:00.000+03:00"`).join('\n'), CTX);
	const lastCubeX = (scrambles: string[]) =>
		parseLastCubeXData(
			['Puzzle;Session;Time(millis);Date(millis);Scramble;Penalty;Remark;Reconstruction']
				.concat(scrambles.map((s, i) => `"Mine";"a";"9000";"${1794666144158 + i}";"${s}";"0";"";""`))
				.join('\r\n')
		);

	it.each([
		['333', [SHORT_PLL, PLL, PLL, PLL]],
		['pyram', [PYRAM_NO_TIPS, PYRAM, PYRAM]],
		['222', [TWO_9, TWO_11, TWO_10]],
	])('is read by most of its scrambles, not by the first one: %s', (cube, scrambles) => {
		for (const data of [twisty(scrambles), lastCubeX(scrambles)]) {
			expect(new Set(data.solves.map((s) => s.scramble_subset))).toEqual(new Set([cube]));
		}
	});
});

describe('csTimer import: which cube a solve belongs to', () => {
	it('keeps 2x2 solves of 9, 10 and 11 moves as 2x2', () => {
		const scrambles = [TWO_9, TWO_9B, TWO_10, TWO_11];
		expect(importedAs('222so', scrambles)).toEqual(scrambles.map(() => 'wca/222'));
	});

	it('keeps Skewb solves as Skewb', () => {
		const scrambles = [SKEWB_8, SKEWB_9, SKEWB_10];
		expect(importedAs('skbso', scrambles)).toEqual(scrambles.map(() => 'wca/skewb'));
	});

	it('keeps short last layer scrambles as 3x3', () => {
		expect(importedAs('oll', ["U2 B U' F' U B' U' F ", "F U2 F' U' F U' F' L "])).toEqual(['wca/333', 'wca/333']);
		expect(importedAs('ll', ["L2 U2 R2 U' L2 U R2 "])).toEqual(['wca/333']);
	});

	it('finds the real cube of every solve in a mixed session, whatever its type is', () => {
		const scrambles = [THREE, TWO_9, SKEWB_9, TWO_11, PYRAM, SQ1, CLOCK];
		const cubes = ['333', '222', 'skewb', '222', 'pyram', 'sq1', 'clock'].map((c) => `wca/${c}`);
		for (const scrType of [null, '333', '222so', 'skbso', 'clkwca']) {
			expect(importedAs(scrType, scrambles)).toEqual(cubes);
		}
	});

	it('lets the session decide a scramble that fits both 2x2 and Skewb', () => {
		const both = ["R U R' U' R U R U' R'"];
		expect(importedAs('222so', both)).toEqual(['wca/222']);
		expect(importedAs('skbso', both)).toEqual(['wca/skewb']);
	});

	it('takes a Pyraminx scramble without tips for Pyraminx, unless the session holds real Skewb solves', () => {
		const pyraminx = Array.from({ length: 20 }, () => PYRAM);
		expect(importedAs('pyrso', [...pyraminx, PYRAM_NO_TIPS])).toEqual(Array(21).fill('wca/pyram'));
		expect(importedAs('pyrso', [PYRAM, PYRAM, SKEWB_8, SKEWB_9])).toEqual(['wca/pyram', 'wca/pyram', 'wca/skewb', 'wca/skewb']);
	});

	it('takes a short last layer scramble for 3x3, unless the session holds real 2x2 solves', () => {
		const pll = "U' L2 D' R2 F2 D' F2 U F2 U' L R' D2 L R' ";
		const short = "R2 U F2 R2 F2 U2 F2 R2 F2 U R2 ";
		expect(importedAs('pll', [...Array(20).fill(pll), short])).toEqual(Array(21).fill('wca/333'));
		expect(importedAs('pll', [pll, THREE, TWO_9, TWO_11])).toEqual(['wca/333', 'wca/333', 'wca/222', 'wca/222']);
	});

	it('does not split a session of a few solves over a single scramble that reads like another cube', () => {
		const pll = "U' L2 D' R2 F2 D' F2 U F2 U' L R' D2 L R' ";
		const short = "R2 U F2 R2 F2 U2 F2 R2 F2 U R2 ";
		expect(importedAs('pyrso', [...Array(7).fill(PYRAM), PYRAM_NO_TIPS])).toEqual(Array(8).fill('wca/pyram'));
		expect(importedAs('pll', [...Array(7).fill(pll), short])).toEqual(Array(8).fill('wca/333'));
		expect(importedAs('oll', [short])).toEqual(['wca/333']);
	});

	it('does not take the turns that end a blindfolded scramble for a 4x4', () => {
		expect(importedAs('333ni', [THREE_BLD])).toEqual(['wca/333']);
	});

	// Type in csTimer -> cube the solve has to land on.
	const GENERATORS: Record<string, string[]> = {
		'333': ['333', '333ni', 'f2l', 'eoline', 'cmll', 'lsemu'],
		[LAST_LAYER]: ['pll', 'oll', 'll', 'cll'],
		'222': ['222so', '222o', '222nb', '222eg', '222eg0', '222eg1', '222eg2', '2223'],
		'444': ['444wca', '444m', '444', '444bld', '4edge'],
		'555': ['555wca', '555', '555bld', '5edge'],
		'666': ['666wca', '666si', '666p', '6edge'],
		'777': ['777wca', '777si', '777p', '7edge'],
		minx: ['mgmp', 'mgmc', 'mgmo', 'minx2g', 'mgms2l'],
		skewb: ['skbso', 'skbo', 'skbnb', 'skb'],
		sq1: ['sqrs', 'sqrcsp', 'sq1pll', 'sq1h', 'sq1t'],
		clock: ['clkwca', 'clkwcab', 'clknf', 'clkc', 'clke', 'clk'],
	};
	it.each(Object.entries(GENERATORS))('reads the scrambles of every %s generator', (session, types) => {
		const cube = session === LAST_LAYER ? '333' : session;
		for (const type of types) {
			const wrong = new Set<string>();
			for (let i = 0; i < 10; i++) {
				const scramble = generateScramble(type);
				// Null leaves the solve in the session's own cube, which is the right one here.
				const event = detectCubeFromScramble(scramble, session)?.scramble_subset ?? cube;
				if (event !== cube) wrong.add(scramble);
			}
			expect({ type, wrong: [...wrong] }).toEqual({ type, wrong: [] });
		}
	});
});
