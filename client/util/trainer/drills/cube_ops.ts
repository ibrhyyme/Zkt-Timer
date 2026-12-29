/**
 * The cube of a drill, as a cubejs model. The drills run on it instead of cubing.js: it is there at
 * once, so a turn is worked out in the call that brings it.
 */
import Cube from 'cubejs';
import {heldRotation, invertTurns} from '../case_cube';
import {CORE_HOLDING, reholdFacelets, type Holding} from '../holding';
import type {FrontFinderOps} from '../front_finder';

// cubejs has no types.
export type CubeState = any;

export const SOLVED = new Cube().asString();

/** cubejs reads neither U2' nor U3. */
const toCubejs = (move: string) =>
	move.includes('3') ? move[0] + (move.endsWith("'") ? '' : "'") : move.includes('2') ? move.replace("'", '') : move;

export function turned(state: CubeState, ...moves: string[]): CubeState {
	const next = state.clone();
	moves.forEach((move) => next.move(toCubejs(move)));
	return next;
}

/** What takes a cube in this state back to solved, as a state. */
export function inverse(state: CubeState): CubeState {
	const {center, cp, co, ep, eo} = state.toJSON();
	const back = new Cube().toJSON();
	center.forEach((face: number, i: number) => (back.center[face] = i));
	cp.forEach((piece: number, i: number) => {
		back.cp[piece] = i;
		back.co[piece] = (3 - co[i]) % 3;
	});
	ep.forEach((piece: number, i: number) => {
		back.ep[piece] = i;
		back.eo[piece] = eo[i];
	});
	return new Cube(back);
}

export const sameCube = (a: CubeState, b: CubeState) =>
	a.cp.every((piece: number, i: number) => piece === b.cp[i] && a.co[i] === b.co[i]) &&
	a.ep.every((piece: number, i: number) => piece === b.ep[i] && a.eo[i] === b.eo[i]);

/** 54 facelets as a state, null for what no cube can have. */
export function readCube(facelets: string): CubeState | null {
	const state = Cube.fromString(facelets);
	return state.asString() === facelets ? state : null;
}

export const cubeOps: FrontFinderOps<CubeState> = {
	apply: (state, move) => turned(state, move),
	normalize(state) {
		const up = state.upright();
		return up ? turned(state, ...up.split(' ')) : state;
	},
	same: sameCube,
	carry: (state, start, end) => state.clone().multiply(inverse(start)).multiply(end),
	read: readCube,
	write: (state) => state.asString(),
};

/** The cube in its own frame (white on top, green in front) as seen in `holding`, and back. */
export const seenIn = (core: CubeState, holding: Holding): CubeState =>
	Cube.fromString(reholdFacelets(core.asString(), CORE_HOLDING, holding));
export const inCore = (seen: CubeState, holding: Holding): CubeState =>
	Cube.fromString(reholdFacelets(seen.asString(), holding, CORE_HOLDING));

/** The state, centres home, that these turns of an algorithm (algTurns) bring to `end`. */
export const before = (turns: string[], end: CubeState = new Cube()): CubeState =>
	turned(end, ...heldRotation(turns).turns, ...invertTurns(turns));

/** U turns by how many quarters they are, clockwise. */
export const TOP_TURNS = [[], ['U'], ['U2'], ["U'"]];
export const isTopTurn = (move: string) => /^U/.test(move);

export const pick = <T>(from: T[], random: () => number): T => from[Math.floor(random() * from.length)];
