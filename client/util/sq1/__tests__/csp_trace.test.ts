import fs from 'fs';
import path from 'path';
import {Sq1State, parseSq1Moves, applySq1Moves, applyLegalSq1Moves, isSq1Sequence} from '../sq1_state';
import {buildCspHolds, traceCsp, sq1ShapeKey, CSP_CATEGORY, CspCase} from '../csp_trace';
import {generateScramble, initScramblers} from '../../../../shared/scramble';

const library = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../../public/trainer/default-algs.json'), 'utf8'));
const cases: CspCase[] = library[CSP_CATEGORY].flatMap((sub: {algorithms: CspCase[]}) => sub.algorithms);
const holds = buildCspHolds(cases);

// Parity of a cube-shaped puzzle, read in each layer's own frame (turned to the solved
// pattern), against the solved puzzle read the same way. Independent of the trace's count.
const solved = new Sq1State();
const pattern = (s: Sq1State, base: number, r: number) =>
	Array.from({length: 12}, (_, i) => (s.pieceAt(base + ((i + r) % 12)) & 1 ? 'c' : 'e')).join('');
function readFrame(s: Sq1State, base: number, r: number): number[] {
	const out: number[] = [];
	for (let i = 0; i < 12; i++) {
		const p = s.pieceAt(base + ((i + r) % 12));
		if (!out.includes(p)) out.push(p);
	}
	return out;
}
function oddAgainst(seq: number[], ref: number[]): boolean {
	const rank = seq.map((p) => ref.indexOf(p));
	let odd = false;
	for (let i = 0; i < rank.length; i++) for (let j = i + 1; j < rank.length; j++) if (rank[i] > rank[j]) odd = !odd;
	return odd;
}
function cubeParity(s: Sq1State): boolean | null {
	const seq: number[] = [];
	for (const base of [0, 12]) {
		const r = [...Array(12).keys()].find((k) => pattern(s, base, k) === pattern(solved, base, 0));
		if (r === undefined) return null;
		seq.push(...readFrame(s, base, r));
	}
	const ref = [...readFrame(solved, 0, 0), ...readFrame(solved, 12, 0)];
	const corners = (l: number[]) => l.filter((p) => p & 1);
	const edges = (l: number[]) => l.filter((p) => !(p & 1));
	return oddAgainst(corners(seq), corners(ref)) !== oddAgainst(edges(seq), edges(ref));
}

describe('CSP trace', () => {
	beforeAll(() => initScramblers());

	it('finds a counting start for every hold of the set', () => {
		const legal = cases.filter((c) => applyLegalSq1Moves(new Sq1State(), parseSq1Moves(c.setup as string)));
		// Three cases of the public set cut a corner on the way: no real shape.
		expect(cases.length - legal.length).toBe(3);
		const keys = new Set(legal.map((c) => sq1ShapeKey(applySq1Moves(new Sq1State(), parseSq1Moves(c.setup as string)))));
		expect(holds.size).toBe(keys.size);
	});

	it('names the algorithm that leaves the cube shape without parity', () => {
		let missing = 0;
		for (const type of ['sqrs', 'sqrcsp', 'sq1h', 'sq1t']) {
			for (let i = 0; i < 150; i++) {
				const scramble = generateScramble(type);
				const trace = traceCsp(scramble, holds);
				expect(trace).not.toBeNull();
				if (!trace) continue;
				expect(trace.groups.reduce((odd, g) => odd !== g.odd, false)).toBe(trace.odd);

				const end = applySq1Moves(new Sq1State(), parseSq1Moves(scramble));
				if (trace.flipped) end.flip();
				applySq1Moves(end, parseSq1Moves(`(${trace.twist[0]},${trace.twist[1]})`));
				expect([end.ul, end.ur, end.dl, end.dr]).toEqual([trace.held.ul, trace.held.ur, trace.held.dl, trace.held.dr]);

				// Without the answer's algorithm in the set, the other one must leave parity.
				const hold = holds.get(sq1ShapeKey(trace.held));
				const other = trace.odd ? hold?.even : hold?.odd;
				if (!trace.algorithm) missing++;
				if (!trace.algorithm && !other) {
					expect(trace.cubeShape && !trace.odd).toBe(true);
					continue;
				}
				applySq1Moves(end, parseSq1Moves((trace.algorithm || other) as string));
				// Turned back over: a whole-puzzle turn moves no piece against another.
				if (trace.flipped) end.flip();
				expect(cubeParity(end)).toBe(!trace.algorithm);
			}
		}
		expect(missing).toBeLessThan(30);
	});

	it('moves the count start without changing the algorithm', () => {
		for (let i = 0; i < 100; i++) {
			const scramble = generateScramble('sqrs');
			const base = traceCsp(scramble, holds);
			const moved = traceCsp(scramble, holds, {top: 1 + (i % 3), bottom: -(i % 2)});
			if (!base || !moved) throw new Error('no trace');
			expect(base.odd).toBe(base.setOdd);
			expect(moved.setOdd).toBe(base.setOdd);
			expect(moved.algorithm).toBe(base.algorithm);
			expect(moved.groups.reduce((odd, g) => odd !== g.odd, false)).toBe(moved.odd);
			// A whole turn of the start is no move at all.
			const top = base.topOrder.length;
			const bottom = base.bottomOrder.length;
			expect(traceCsp(scramble, holds, {top, bottom: -bottom})).toEqual(base);
			// The start moves along the same pieces: the reading is the set's, turned.
			expect(moved.topOrder[0]).toBe(base.topOrder[(1 + (i % 3)) % top]);
		}
	});

	it('tells a pasted sequence from other text', () => {
		expect(isSq1Sequence('(1,0)/ (-1,-1)/ (3,0)/')).toBe(true);
		expect(isSq1Sequence('/ -1,-2 / -3,0 /')).toBe(true);
		expect(isSq1Sequence('(4,0)/ (-1,0)`/` (3,0)')).toBe(true);
		expect(isSq1Sequence('abc')).toBe(false);
		expect(isSq1Sequence('(1,0)/ R U')).toBe(false);
		expect(isSq1Sequence('/')).toBe(false);
	});

	it('reads the phase mark of random-state scrambles', () => {
		const marked = ' (4,0)/ (5,2)/ (-2,4)/ (0,-3)/ (6,-3)/ (3,0)/ (-1,0)`/` (3,0)/ (3,0)/ (4,0)/ (4,-1)/ (-5,0)/ (0,-2) ';
		expect(traceCsp(marked, holds)).toEqual(traceCsp(marked.replace(/`/g, ''), holds));
	});
});
