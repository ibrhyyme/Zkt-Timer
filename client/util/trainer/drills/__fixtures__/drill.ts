import Cube from 'cubejs';
import {faceTurns} from '../../__fixtures__/face_turns';
import type {Holding} from '../../holding';
import {readCube, seenIn} from '../cube_ops';
import type {DrillCase, DrillInput, DrillView} from '../types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const library = require('../../../../../public/trainer/default-algs.json') as Record<
	string,
	{subset: string; algorithms: {name: string; algorithm: string; alternatives?: string[]}[]}[]
>;

export const casesOf = (category: string): DrillCase[] =>
	library[category].flatMap(({subset, algorithms}) =>
		algorithms.map(({name, algorithm}) => ({category, subset, name, algorithm}))
	);

/** Every way the library solves the cases of a category. */
export const algorithmsOf = (category: string): DrillCase[] =>
	library[category].flatMap(({subset, algorithms}) =>
		algorithms.flatMap(({name, algorithm, alternatives = []}) =>
			[algorithm, ...alternatives].map((one) => ({category, subset, name, algorithm: one}))
		)
	);

/** The cube of a drill as whoever holds it sees it, centres home. */
export const seenOn = ({view: {facelets, holding}}: {view: DrillView}): string => seenIn(readCube(facelets), holding).asString();

/** The same numbers every time (mulberry32). */
export function seeded(seed: number): () => number {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Someone with a smart cube: makes written moves and lets the drill know, a turn every `pace` ms. */
export class Solver {
	now = 1_000_000;
	/** The cube in the hand, whatever state it is in. */
	readonly inHand: any = new Cube().move("R2 U' F D2 L");
	private frame: any;

	constructor(private readonly drill: DrillInput, holding: Holding, public pace = 100) {
		this.hold(holding);
	}

	hold({rotation}: Holding): void {
		this.frame = new Cube();
		if (rotation) this.frame.move(rotation);
	}

	/** The turns the cube reports for these moves. The cube stays in the hand as they leave it. */
	turns = (alg: string) => faceTurns(alg, this.frame);

	play(alg: string): void {
		this.turns(alg).forEach((turn) => this.turn(turn));
	}

	turn(turn: string): void {
		this.now += this.pace;
		this.inHand.move(turn);
		this.drill.turn({turn, at: this.now});
	}

	/** The cube says how it stands. */
	report(): void {
		this.drill.report(this.inHand.asString(), this.now);
	}

	wait(ms: number): void {
		this.now += ms;
		this.drill.tick(this.now);
	}
}
