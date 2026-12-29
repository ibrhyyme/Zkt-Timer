/**
 * The cases of the OLL to PLL drill. An OLL comes up so that its own algorithm leaves the PLL that is
 * due; what is really left depends on the algorithm it was solved with, so the PLL is read from the
 * cube then. Everything here is on the cube as it is seen, top layer on top.
 */
import Cube from 'cubejs';
import {algTurns, invertTurns} from '../case_cube';
import {before, isTopTurn, pick, TOP_TURNS, turned, type CubeState} from './cube_ops';
import type {DrillCase} from './types';

/** The fewest turns first: a case that looks the same from two sides takes the shorter way. */
const SHORT_FIRST = [0, 1, 3, 2];

/** A PLL on the cube and the way to solve it: U turns, the algorithm, U turns. */
export interface PllWay {
	case: DrillCase;
	first: number;
	/** Without U turns at its start and end, they are in `first` and `last`. */
	moves: string[];
	last: number;
}

/** Every way a PLL can lie on the cube, found by the cube's facelets. */
export function pllWays(cases: DrillCase[]): Map<string, PllWay> {
	const ways = new Map<string, PllWay>();
	for (const one of cases) {
		const moves = algTurns(one.algorithm);
		if (!moves) continue;
		while (moves.length > 0 && isTopTurn(moves[0])) moves.shift();
		while (moves.length > 0 && isTopTurn(moves[moves.length - 1])) moves.pop();
		const starts = TOP_TURNS.map((last) => before(moves, turned(new Cube(), ...invertTurns(last))));
		for (const first of SHORT_FIRST) {
			for (const last of SHORT_FIRST) {
				const key = turned(starts[last], ...invertTurns(TOP_TURNS[first])).asString();
				if (!ways.has(key)) ways.set(key, {case: one, first, moves, last});
			}
		}
	}
	return ways;
}

/** How many quarters of the top solve this cube, null when it takes more than that. */
export function topTurnsLeft(state: CubeState): number | null {
	const left = TOP_TURNS.findIndex((turns) => turned(state, ...turns).isSolved());
	return left < 0 ? null : left;
}

/** Which case is next: each OLL once before any comes again, and the PLLs that came up least. */
export class FlowOrder {
	private bag: DrillCase[] = [];
	private last: DrillCase | null = null;
	private readonly seen: Map<DrillCase, number>;
	private readonly ways: PllWay[];
	private readonly states: string[];

	constructor(
		private readonly olls: DrillCase[],
		ways: Map<string, PllWay>,
		private readonly random: () => number
	) {
		this.states = [...ways.keys()];
		this.ways = [...ways.values()];
		this.seen = new Map(this.ways.map((way) => [way.case, 0]));
	}

	/** A solve ended with this one. */
	came(pll: DrillCase): void {
		this.seen.set(pll, (this.seen.get(pll) ?? 0) + 1);
	}

	next(): {oll: DrillCase; state: CubeState} {
		if (this.bag.length === 0) this.bag = this.olls.slice();
		const rest = this.bag.filter((one) => one !== this.last);
		const oll = pick(rest.length > 0 ? rest : this.bag, this.random);
		this.bag.splice(this.bag.indexOf(oll), 1);
		this.last = oll;

		const least = Math.min(...this.seen.values());
		const pll = pick([...this.seen.keys()].filter((one) => this.seen.get(one) === least), this.random);
		const state = pick(this.states.filter((_, i) => this.ways[i].case === pll), this.random);
		return {oll, state: before(algTurns(oll.algorithm)!, Cube.fromString(state))};
	}
}
