/**
 * The pairs of endless F2L: is one done, what is its case, and a new one in its place.
 *
 * Everything here is on the cube as it is seen: the cross at the bottom, the slots by where they are.
 */
import Cube from 'cubejs';
import {algTurns} from '../case_cube';
import {F2L_SLOTS, splitCaseName, type F2LSlot} from '../case_rows';
import {countHTM} from '../../../../shared/util/solve/move_counter';
import {before, isTopTurn, pick, TOP_TURNS, type CubeState} from './cube_ops';
import type {DrillCase} from './types';

/** The place of each slot's corner and edge, and the number of the pieces that belong there (cubejs). */
const PLACE: Record<F2LSlot, {corner: number; edge: number}> = {
	front_right: {corner: 4, edge: 8},
	front_left: {corner: 5, edge: 9},
	back_left: {corner: 6, edge: 10},
	back_right: {corner: 7, edge: 11},
};
const CROSS = [4, 5, 6, 7];
/** The last layer has the first four corners and edges, on top as well. */
const TOP = [0, 1, 2, 3];

const cornerHome = (state: CubeState, i: number) => state.cp[i] === i && state.co[i] === 0;
const edgeHome = (state: CubeState, i: number) => state.ep[i] === i && state.eo[i] === 0;

export const pairDone = (state: CubeState, slot: F2LSlot) =>
	cornerHome(state, PLACE[slot].corner) && edgeHome(state, PLACE[slot].edge);

/** The cross and the slots that are not to be solved stand. */
export const baseStands = (state: CubeState, open: F2LSlot[]) =>
	CROSS.every((i) => edgeHome(state, i)) &&
	F2L_SLOTS.every((slot) => open.includes(slot) || pairDone(state, slot));

const isOdd = (order: number[]) =>
	order.reduce((n, piece, i) => n + order.slice(i + 1).filter((later) => later < piece).length, 0) % 2 === 1;

/**
 * A finished pair out of its slot: its two pieces go anywhere on top, or stay in the slot turned
 * wrong. They change places with pieces of the last layer, so no other pair moves. Whatever does not
 * add up to a cube that can be solved is put right on the last layer.
 */
export function dealPair(state: CubeState, slot: F2LSlot, random: () => number): CubeState {
	const {corner, edge} = PLACE[slot];
	for (;;) {
		const next = state.toJSON();
		const move = (pieces: number[], turns: number[], home: number, ways: number) => {
			const place = pick([home, ...TOP.filter((i) => pieces[i] < 4)], random);
			[pieces[home], pieces[place]] = [pieces[place], pieces[home]];
			[turns[home], turns[place]] = [turns[place], turns[home]];
			turns[place] = Math.floor(random() * ways);
			const spare = pieces.findIndex((piece) => piece < 4);
			const sum = turns.reduce((a, b) => a + b, 0) - turns[spare];
			turns[spare] = (ways - (sum % ways)) % ways;
		};
		move(next.cp, next.co, corner, 3);
		move(next.ep, next.eo, edge, 2);
		if (isOdd(next.cp) !== isOdd(next.ep)) {
			const [a, b] = next.ep.flatMap((piece: number, i: number) => (piece < 4 ? [i] : []));
			[next.ep[a], next.ep[b]] = [next.ep[b], next.ep[a]];
			[next.eo[a], next.eo[b]] = [next.eo[b], next.eo[a]];
		}
		const dealt = new Cube(next);
		if (!pairDone(dealt, slot)) return dealt;
	}
}

/** Where the pair of a slot is, as text. */
function pairAt(state: CubeState, slot: F2LSlot): string {
	const corner = state.cp.indexOf(PLACE[slot].corner);
	const edge = state.ep.indexOf(PLACE[slot].edge);
	return [slot, corner, state.co[corner], edge, state.eo[edge]].join(' ');
}

export type PairNames = (state: CubeState, slot: F2LSlot) => {case: DrillCase; turns: number} | null;

/**
 * Finds the case of a pair, whichever way the top layer is turned. The first list that has it names it:
 * F2L, then Advanced F2L (a piece in another open slot).
 */
export function pairNames(...lists: DrillCase[][]): PairNames {
	const names = new Map<string, {case: DrillCase; turns: number}>();
	for (const one of lists.flat()) {
		const turns = algTurns(one.algorithm);
		if (!turns) continue;
		const {slot: named} = splitCaseName(one.name);
		while (isTopTurn(turns[0])) turns.shift();
		for (const first of TOP_TURNS) {
			const state = before([...first, ...turns]);
			const entry = {case: one, turns: countHTM([...first, ...turns])};
			for (const slot of named ? [named] : F2L_SLOTS) {
				const key = pairAt(state, slot);
				if (!pairDone(state, slot) && !names.has(key)) names.set(key, entry);
			}
		}
	}
	return (state, slot) => names.get(pairAt(state, slot)) ?? null;
}
