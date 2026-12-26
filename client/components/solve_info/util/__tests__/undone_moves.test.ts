/** Moves taken back, put back into the solve card's move list (undone_moves.ts). */

import Cube from 'cubejs';
import { ParsedTurn } from '../../../../../shared/smart_cube/parse_turns';
import { framesAlongTokens, ReconstructionToken } from '../../../../../shared/smart_cube/rotation_reconstruction';
import { prepareAlgs } from '../../../../../shared/smart_cube/ll_alg_match';
import { reconstructFromState } from '../../../../../shared/smart_cube/state_reconstruction';
import { insertUndone, keptSteps, stepMovesWithUndone, UndoneRun, withoutUndone } from '../undone_moves';

/** A turn every 200 ms; one written "+R" comes 20 ms after the one before it, as a slice's second face does. */
function turnsOf(text: string): ParsedTurn[] {
	let at = 0;
	return text.split(' ').map((word) => {
		at += word.startsWith('+') ? 20 : 200;
		return { turn: word.replace('+', ''), completedAt: at };
	});
}

/** "R U (F D D' F')" with the runs in brackets: the turns, and where the runs stand. */
function parse(text: string): { turns: ParsedTurn[]; runs: UndoneRun[] } {
	const runs: UndoneRun[] = [];
	const words = text.split(' ').map((word, i) => {
		if (word.startsWith('(')) runs.push({ from: i, to: -1 });
		if (word.endsWith(')')) runs[runs.length - 1].to = i;
		return word.replace(/[()]/g, '');
	});
	return { turns: turnsOf(words.join(' ')), runs };
}

const shown = (moves: { move: string; undone: boolean }[]) => moves.map((k) => (k.undone ? `(${k.move})` : k.move)).join(' ');

describe('plain rows', () => {
	const plain = (text: string, range?: [number, number]) => {
		const { turns, runs } = parse(text);
		return shown(stepMovesWithUndone(turns, range || [0, turns.length], runs));
	};

	it('shows the moves taken back where they were made, the rest tidied as before', () => {
		expect(plain("U U' R (D L D' D L' D') U U R'")).toBe("R (D) (L) (D') (D) (L') (D') U2 R'");
	});

	it('writes a half turn as one move, the way it is counted', () => {
		expect(plain("(R R U F F' U' R' R') D")).toBe("(R2) (U) (F) (F') (U') (R2) D");
	});

	it('keeps the two halves of a turn it came between', () => {
		expect(plain("D (L F R R' F' L') D")).toBe("D (L) (F) (R) (R') (F') (L') D");
	});

	it('leaves a run to the step it belongs to', () => {
		const text = "R U (D L D' D L' D') F";
		expect(plain(text, [0, 2])).toBe('R U');
		expect(plain(text, [2, 9])).toBe("(D) (L) (D') (D) (L') (D') F");
	});
});

describe('a reading with rotations', () => {
	/** Reads the solve as SolutionInfo does and gives back its rows. */
	function read(text: string, stepEnds: number[], holding = '', algs: string[] = []) {
		const { turns, runs } = parse(text);
		const kept = withoutUndone(turns, runs);
		const ranges = keptSteps(kept, stepEnds);
		const { holding: held, tokens } = reconstructFromState(kept.turns, ranges.map((range) => ({ range, algs: prepareAlgs(algs) })), holding);
		const byStep = insertUndone(
			ranges.map(([start, end]) => tokens.filter((k) => k.rawStart >= start && k.rawStart < end)),
			held, turns, kept.index, stepEnds, runs
		);
		return { turns, runs, held, byStep };
	}

	// What a slice or a wide move turns, a clockwise quarter of it (the middle is not reported).
	const FACES: Record<string, string> = { M: "R L'", E: "U D'", S: "F' B", r: 'L', l: 'R', u: 'D', d: 'U', f: 'B', b: 'F' };
	/** Every token turns what the raw turns behind it turned, in the frame it is written in. */
	function expectTrue(turns: ParsedTurn[], held: string, tokens: ReconstructionToken[]) {
		const frames = framesAlongTokens(tokens, held);
		tokens.forEach((token, i) => {
			if (token.kind === 'rotation') return;
			const written = new Cube();
			const quarters = { '2': 2, "'": 3 }[token.move[1]] ?? 1;
			for (let q = 0; q < quarters; q++) {
				for (const part of (FACES[token.move[0]] || token.move[0]).split(' ')) written.move(frames[i][part[0] as 'U'] + part.slice(1));
			}
			const turned = new Cube();
			token.raws.forEach((r) => turned.move(turns[r].turn));
			expect([token.move, written.asString()]).toEqual([token.move, turned.asString()]);
		});
	}
	const letters = (byStep: ReconstructionToken[][], runs: UndoneRun[]) =>
		byStep.map((tokens) =>
			shown(tokens.map((k) => ({ move: k.move, undone: k.raws.some((raw) => runs.some((run) => raw >= run.from && raw <= run.to)) })))
		);

	it.each([
		["R U (D L D' D L' D') R' F", [8, 10], 'z2'],
		["D (L F R R' F' L') D R U' R' L U L'", [8, 11, 14], ''],
		["F R (U B U' U B' U') (R F D D' F' R') U' L", [16], "x'"],
		["R L' F F R' L (U F R R' F' U') D", [6, 13], 'z2'],
	])('%s: every turn once, in order, and the text still solves the same', (text, stepEnds, holding) => {
		const { turns, runs, held, byStep } = read(text, stepEnds, holding);
		const tokens = byStep.flat();
		expect(tokens.flatMap((k) => k.raws).sort((a, b) => a - b)).toEqual(turns.map((_, i) => i));

		const isUndone = (raw: number) => runs.some((run) => raw >= run.from && raw <= run.to);
		for (const token of tokens) expect(new Set(token.raws.map(isUndone)).size).toBeLessThanOrEqual(1);

		// The core turn a token stands for, back through the frame it is written in.
		const frames = framesAlongTokens(tokens, held);
		tokens.forEach((token, i) => {
			if (token.kind !== 'turn') return;
			const written = new Cube();
			written.move(frames[i][token.move[0] as 'U'] + token.move.slice(1));
			const turned = new Cube();
			token.raws.forEach((r) => turned.move(turns[r].turn));
			expect(written.asString()).toBe(turned.asString());
		});
	});

	it('comes between the two halves of an M2, read the way the cube was held there', () => {
		const { turns, runs, held, byStep } = read("U R +L' (U F D D' F' U') R +L' U", [12]);
		expect(letters(byStep, runs)).toEqual(["U M (F) (D) (B) (B') (D') (F') M D"]);
		expectTrue(turns, held, byStep.flat());
		expect(byStep.flat().flatMap((k) => k.raws)).toEqual(turns.map((_, i) => i));
	});

	/** What the cube reports for an algorithm done slowly, one quarter turn at a time. */
	function reported(alg: string): string[] {
		const moves = alg.split(' ').map((move) => ({ move, kind: move[0] === 'M' ? 'slice' : move[0] === 'r' ? 'wide' : 'turn' }));
		const frames = framesAlongTokens(moves as ReconstructionToken[], '');
		return moves.flatMap(({ move }, i) => {
			const quarter = (FACES[move[0]] || move[0]).split(' ').map((part) => frames[i][part[0] as 'U'] + part.slice(1));
			if (move[1] === '2') return [...quarter, ...quarter];
			return move[1] === "'" ? quarter.map((k) => (k[1] ? k[0] : k + "'")) : quarter;
		});
	}

	it.each([
		['F R', "(U B U' U B' U') U U'"],
		['F R', "U U' (U B U' U B' U')"],
		["F (U B U' U B' U') R", "U' U"],
	])('%s | %s: turns that cancel out before a known algorithm do not hide it', (before, atStart) => {
		const alg = "R U R' U' M' U R U' R' M";
		const text = [before, atStart, ...reported(alg)].join(' ');
		const { turns, runs, held, byStep } = read(text, [before.split(' ').length, text.split(' ').length], '', [alg]);
		const isUndone = (raw: number) => runs.some((run) => raw >= run.from && raw <= run.to);
		expect(byStep[1].filter((k) => !k.raws.some(isUndone)).map((k) => k.move).join(' ')).toBe(alg);
		expectTrue(turns, held, byStep.flat());
	});

	it.each(["M2 U M U2 M' U M2", "r U R' U' r' F R F'", "r2 U R2 U' r2 U R2 U'"])('%s: broken off at any of its turns it still turns what was turned', (alg) => {
		const words = reported(alg);
		for (let i = 1; i < words.length; i++) {
			const text = [...words.slice(0, i), "(D F U U' F' D')", ...words.slice(i)].join(' ');
			const { turns, runs, held, byStep } = read(text, [words.length + 6], '', [alg]);
			const tokens = byStep.flat();
			expect(tokens.some((k) => k.kind !== 'turn' && k.kind !== 'rotation')).toBe(true);
			expectTrue(turns, held, tokens);
			// The replay plays them token by token: every turn once, to the same cube.
			const raws = tokens.flatMap((k) => k.raws);
			expect([...raws].sort((a, b) => a - b)).toEqual(turns.map((_, at) => at));
			const played = new Cube();
			for (const raw of raws) played.move(turns[raw].turn);
			const made = new Cube();
			for (const k of turns) made.move(k.turn);
			expect(played.asString()).toBe(made.asString());
			// Nothing holds turns from both sides of the run.
			for (const k of tokens) expect(k.raws.some((r) => r < runs[0].from) && k.raws.some((r) => r > runs[0].to)).toBe(false);
		}
	});

	it('writes no move for a half whose turns cancel out, and still plays them', () => {
		const { turns, runs, held, byStep } = read("R (U F D L L' D' F' U') R", [10]);
		expect(letters(byStep, runs)).toEqual(["R (U) (F) (D) (L) (L') (D') (F') (U') R"]);
		const odd = read("R U (F D L L' D' F') U U' R", [11]);
		expect(letters(odd.byStep, odd.runs)).toEqual(["R U (F) (D) (L) (L') (D') (F') R"]);
		expectTrue(odd.turns, odd.held, odd.byStep.flat());
		expect(odd.byStep.flat().flatMap((k) => k.raws)).toEqual(odd.turns.map((_, i) => i));
		expectTrue(turns, held, byStep.flat());
	});

	it('takes two runs inside one move', () => {
		const { turns, runs, held, byStep } = read("R U (F D L L' D' F') U (F D L L' D' F') U' R", [17]);
		expect(letters(byStep, runs)).toEqual(["R U (F) (D) (L) (L') (D') (F') U (F) (D) (L) (L') (D') (F') U' R"]);
		expectTrue(turns, held, byStep.flat());
		expect(byStep.flat().flatMap((k) => k.raws)).toEqual(turns.map((_, i) => i));
	});

	it('goes after a rotation the step starts with', () => {
		const rows = read("R U R' U' (D L D' D L' D') L U L' U'", [4, 14]).byStep;
		const first = rows[1].findIndex((k) => k.raws[0] === 4);
		expect(rows[1].slice(0, first).every((k) => k.kind === 'rotation')).toBe(true);
	});
});
