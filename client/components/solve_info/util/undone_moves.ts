import { ParsedTurn } from '../../../../shared/smart_cube/parse_turns';
import { applyRotation, Face, Frame, framesAlongTokens, ReconstructionToken } from '../../../../shared/smart_cube/rotation_reconstruction';
import { getPrettyMoves } from '../../../../shared/util/solve/pretty_moves';
import { isMistake, SolveMoves } from '../../../../shared/util/solve/time_loss';

/**
 * The moves a solver took back, put where they were made. A step's move text is tidied (U U'
 * is nothing), and moves taken back cancel all the way down, so the solve card's list left
 * them out. Only mistakes come back; hands kept busy with U U' stay tidied away.
 */

/** A run of raw turns taken back, `to` inclusive. */
export interface UndoneRun {
	from: number;
	to: number;
}

/** The solve's mistakes in the order they were made; empty when there are none to show. */
export function undoneRuns(moves: SolveMoves | null): UndoneRun[] {
	return (moves?.undone || []).flat().filter(isMistake);
}

const QUARTERS: Record<string, number> = { '': 1, '2': 2, "'": 3 };
const SUFFIXES = ['', '', '2', "'"];
const quartersOf = (turn: string) => QUARTERS[turn.slice(1)] ?? 0;

/** Two quarter turns the same way are written as one half turn, as they are counted. */
function pairUp<T>(items: T[], turnOf: (item: T) => string): T[][] {
	const pairs: T[][] = [];
	for (const item of items) {
		const last = pairs[pairs.length - 1];
		if (last?.length === 1 && turnOf(last[0]) === turnOf(item) && quartersOf(turnOf(item)) !== 2) last.push(item);
		else pairs.push([item]);
	}
	return pairs;
}

const pairName = (turns: string[]) => (turns.length === 2 ? `${turns[0][0]}2` : turns[0]);

export interface ShownMove {
	move: string;
	undone: boolean;
}

/** One step's moves as its text writes them, with the runs taken back in their places. */
export function stepMovesWithUndone(turns: ParsedTurn[], [start, end]: [number, number], runs: UndoneRun[]): ShownMove[] {
	const out: ShownMove[] = [];
	const tidy = (from: number, to: number) => {
		const text = getPrettyMoves(turns.slice(from, to).map((k) => ({ turn: k.turn, timestamp: k.completedAt })), false);
		for (const move of text.split(' ').filter(Boolean)) out.push({ move, undone: false });
	};
	let at = start;
	for (const run of runs) {
		if (run.from < start || run.to >= end) continue;
		tidy(at, run.from);
		for (const pair of pairUp(turns.slice(run.from, run.to + 1), (k) => k.turn)) {
			out.push({ move: pairName(pair.map((k) => k.turn)), undone: true });
		}
		at = run.to + 1;
	}
	tidy(at, end);
	return out;
}

/** The solve without the turns taken back; `index[k]` is where its turn `k` stands in the whole. */
export function withoutUndone(turns: ParsedTurn[], runs: UndoneRun[]): { turns: ParsedTurn[]; index: number[] } {
	const index = turns.map((_, i) => i).filter((i) => !runs.some((run) => i >= run.from && i <= run.to));
	return { turns: index.map((i) => turns[i]), index };
}

/**
 * Each step's [start, end) in the kept turns. Turns at the start of a step that cancel out go to
 * the step before, as in splitTurnsBySteps: in front of a known algorithm they would hide it.
 */
export function keptSteps(kept: { turns: ParsedTurn[]; index: number[] }, stepEnds: number[]): [number, number][] {
	const tidy = (from: number, to: number) => getPrettyMoves(kept.turns.slice(from, to).map((k) => ({ turn: k.turn, timestamp: 0 })), false);
	const ends = stepEnds.map((end) => kept.index.filter((i) => i < end).length);
	let start = 0;
	return ends.map((own) => {
		let end = Math.max(own, start);
		const text = tidy(start, end);
		for (let to = ends.find((e) => e > end) ?? end; to > end; to--) if (tidy(start, to) === text) end = to;
		const range: [number, number] = [start, end];
		start = end;
		return range;
	});
}

/** A token of the whole solve, holding turns `raws` of it. */
function tokenOf(move: string, raws: number[], turns: ParsedTurn[], kind: ReconstructionToken['kind'] = 'turn'): ReconstructionToken {
	return { move, kind, raws, rawStart: raws[0], rawEnd: raws[raws.length - 1] + 1, t: turns[raws[0]].completedAt };
}

/** What a slice or a wide move turns: the first face the way its own quarters go, the second against them. */
const TURNED: Record<string, string[]> = {
	M: ['R', 'L'], E: ['U', 'D'], S: ['B', 'F'],
	r: ['L'], l: ['R'], u: ['D'], d: ['U'], f: ['B'], b: ['F'],
};
const ROTATIONS = ['x', 'y', 'z'].flatMap((axis) => ["", "'", '2'].map((suffix) => axis + suffix));

const positionOf = (frame: Frame, turn: string) => (Object.keys(frame) as Face[]).find((position) => frame[position] === turn[0]);

/**
 * A move the solver broke off for a run and finished after it, as the parts it was made in: D D
 * around a run reads as one D2 without it, two Ms as one M2. A part whose turns cancel out has an
 * empty `move`. `before` and `after` are how the cube was held on either side of the whole move.
 */
function splitAround(token: ReconstructionToken, before: Frame, after: Frame, turns: ParsedTurn[], runs: UndoneRun[]): ReconstructionToken[] {
	const parts: number[][] = [];
	token.raws.forEach((raw, i) => {
		if (!i || runs.some((run) => run.from > token.raws[i - 1] && run.to < raw)) parts.push([]);
		parts[parts.length - 1].push(raw);
	});
	if (parts.length < 2) return [token];

	const made = parts.map((raws) => {
		const quarters: Record<string, number> = {};
		for (const raw of raws) {
			const position = positionOf(before, turns[raw].turn);
			quarters[position] = ((quarters[position] || 0) + quartersOf(turns[raw].turn)) % 4;
		}
		return quarters;
	});
	const letter = token.move[0];
	const [along, against] = TURNED[letter] || [letter];
	const names = made.map((quarters) => {
		const n = quarters[along] || 0;
		const whole = Object.keys({ ...quarters, [against || along]: 0 }).every(
			(face) => (quarters[face] || 0) === (face === along ? n : face === against ? (4 - n) % 4 : 0)
		);
		return whole ? (n ? letter + SUFFIXES[n] : '') : null;
	});
	if (!names.includes(null)) return parts.map((raws, i) => tokenOf(names[i], raws, turns, token.kind));

	// Broken off inside a slice, one face turned and the other not yet: written as the face turns
	// they were, and the turn of the whole cube the slice stood for at the end.
	const out = parts.flatMap((raws, i) => {
		const faces = Object.keys(made[i]).filter((face) => made[i][face]);
		if (!faces.length) return [tokenOf('', raws, turns)];
		return faces.map((face, k) => {
			const own = raws.filter((raw) => {
				const position = positionOf(before, turns[raw].turn);
				return position === face || (!k && !made[i][position]);
			});
			return tokenOf(face + SUFFIXES[made[i][face]], own, turns);
		});
	});
	const rotation = ROTATIONS.find((r) => {
		const turned = applyRotation(before, r);
		return (Object.keys(after) as Face[]).every((position) => turned[position] === after[position]);
	});
	const end = token.rawEnd;
	if (rotation) out.push({ move: rotation, kind: 'rotation', raws: [], rawStart: end, rawEnd: end, t: turns[end - 1].completedAt });
	return out;
}

/**
 * The runs taken back, put into a reading made without them (`byStep`, whose turns count in the
 * kept ones). They changed nothing, so each is read the way the cube was held where it stands.
 * Turns that cancel out beside a run are written nowhere; the replay plays them with their neighbour.
 */
export function insertUndone(
	byStep: ReconstructionToken[][],
	holding: string,
	turns: ParsedTurn[],
	index: number[],
	stepEnds: number[],
	runs: UndoneRun[]
): ReconstructionToken[][] {
	const read = byStep.map((tokens) =>
		tokens.map((k) => ({
			...k,
			raws: k.raws.map((r) => index[r]),
			rawStart: index[k.rawStart] ?? turns.length,
			rawEnd: k.raws.length ? index[k.raws[k.raws.length - 1]] + 1 : index[k.rawStart] ?? turns.length,
		}))
	);
	const frames = framesAlongTokens(read.flat(), holding);
	let played = 0;
	const steps = read.map((tokens) =>
		tokens.flatMap((k) => {
			played++;
			return splitAround(k, frames[played - 1], frames[played], turns, runs);
		})
	);
	for (const run of runs) {
		const step = stepEnds.findIndex((end) => run.to < end);
		const tokens = steps[step];
		let at = tokens.findIndex((k) => k.raws.length && k.raws[0] > run.from);
		if (at < 0) at = tokens.length;

		const offset = steps.slice(0, step).reduce((sum, s) => sum + s.length, 0);
		const frame = framesAlongTokens(steps.flat(), holding)[offset + at];
		const raws = turns.map((_, i) => i).slice(run.from, run.to + 1);
		tokens.splice(
			at,
			0,
			...pairUp(raws, (r) => turns[r].turn).map((pair) => {
				const name = pairName(pair.map((r) => turns[r].turn));
				return tokenOf(positionOf(frame, name) + name.slice(1), pair, turns);
			})
		);
	}
	for (const tokens of steps) {
		for (let i = tokens.length - 1; i >= 0; i--) {
			if (tokens[i].move) continue;
			const into = tokens[i - 1]?.raws.length ? i - 1 : i + 1;
			const raws = [...tokens[into].raws, ...tokens[i].raws].sort((a, b) => a - b);
			tokens[into] = tokenOf(tokens[into].move, raws, turns, tokens[into].kind);
			tokens.splice(i, 1);
		}
	}
	return steps;
}
