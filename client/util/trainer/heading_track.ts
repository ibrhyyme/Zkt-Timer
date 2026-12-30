/**
 * Which way the solver sits, followed from turn to turn: the heading of a sensor that feels gravity but
 * loses its direction, a little all the time and more with every slice (GyroView).
 *
 * It is not measured by anything, but every turn says something about it. A cube is turned while it is
 * square to the solver, whatever its front. The side that is turned tells which way round: an algorithm that
 * is followed says which one it is (told), else (endless F2L) it is mostly the right or the left one, seldom
 * the front, hardly ever the back. One turn proves nothing, a look at a side or a leaning hand passes; over
 * many the heading is found again.
 *
 * A whole quarter it loses only with slices and wide turns, so only for a while after those the sides are
 * listened to: whoever solves three pairs with the front alone has not lost anything.
 *
 * So every heading has a weight: it spreads a little with each turn, and grows where the turn fits.
 */
import * as THREE from 'three';
import type {Holding} from './holding';
import type {CubeFace} from '../../components/trainer/types';

const DEG = Math.PI / 180;
const COUNT = 72;
const STEP = (2 * Math.PI) / COUNT;

/** How far the sensor may have gone from one turn to the next. */
const DRIFT_DEG = 5;
/** How sure it is when it was just learned. */
const LEARNED_DEG = 8;
/** What a turn says for a square cube, for the side an algorithm has it on, for the right or the left side, and for the front against the back. */
const SQUARE = 1;
const TOLD = 1.5;
/** Little for which of two opposite sides: with one side alone the left hand does from here what the right one does from behind. */
const TOLD_WAY = 0.15;
const SIDE = 0.8;
const FRONT = 0.05;
/** Any turn can be made in any way. */
const STRAY = 0.02;
/** After a slice or a wide turn it may be anywhere, and the sides are listened to for so many turns. */
const LOST = 0.0001;
const LISTENS = 40;
/** So far from where they were listened to last, it may have slid into the next quarter: a hand can hold the cube to the side for a while. */
const WENT_DEG = 30;
/** Half a quarter to each side, in steps. */
const HALF = COUNT / 8;
/**
 * The cube rolls with the side that was turned: that may be a wide turn, made on the other side, and it is one when
 * it went so far. Half of it is done when the turn is reported (364 recorded ones: 55 degrees), so it is counted from
 * a reading so long before. Of 5525 plain turns nine in ten rolled less than 24 degrees.
 */
export const BEFORE_ROLL_MS = 300;
const ROLLS = Math.sin((17.5 * Math.PI) / 180);
const ROLLED = Math.sin((30 * Math.PI) / 180);
const ROLL_MS = 300;
/** A face nearer to the top or the bottom than this is no side. */
const SIDE_HEIGHT = 0.6;

const CORE: Record<CubeFace, [number, number, number]> = {
	U: [0, 1, 0],
	D: [0, -1, 0],
	R: [1, 0, 0],
	L: [-1, 0, 0],
	F: [0, 0, 1],
	B: [0, 0, -1],
};
const AXES: CubeFace[] = ['R', 'U', 'F'];

interface Turn {
	/** How the cube stood as it was turned, and BEFORE_ROLL_MS earlier. */
	reading: THREE.Quaternion;
	before: THREE.Quaternion;
	face: CubeFace;
	at: number;
}

export class HeadingTrack {
	private weights: number[];
	/** The sides turned last, until it is seen that they were no slice and no wide turn. */
	private last: Turn[] = [];
	/** One that the cube began to roll with. */
	private rolling: Turn | null = null;
	/** The last one that was listened to: `F' U' F` is one sign, not two. */
	private heard: {face: CubeFace; from: number} | null = null;
	/** For so many turns more, since the heading was this. */
	private listens = 0;
	private listenedAt = 0;

	/** `heading` (radians): learned another way, from one look at the cube. It may be a quarter off. */
	constructor(heading: number) {
		this.weights = Array.from({length: COUNT}, (_, i) => {
			const off = Math.atan2(Math.sin(i * STEP - heading), Math.cos(i * STEP - heading)) / (LEARNED_DEG * DEG);
			return Math.exp((-off * off) / 2);
		});
		this.listen();
	}

	/**
	 * The cube stood like this in the sensor's world as a side was turned. `face`: the core's face, where no algorithm
	 * says which one it is to be, else null. `slice`: this turn and the one before it are one. `before`: BEFORE_ROLL_MS earlier.
	 */
	turned(reading: THREE.Quaternion, face: CubeFace | null, slice: boolean, at: number, before = reading): void {
		const axes = AXES.map((axis) => {
			const {x, z} = new THREE.Vector3(...CORE[axis]).applyQuaternion(reading);
			// The one on top points nowhere.
			return {from: Math.atan2(x, z), size: (x * x + z * z) ** 2 / 2};
		});
		if (slice) {
			this.last.pop();
			this.listen();
		} else if (face) this.last.push({reading, before, face, at});
		// Turned while it still rolls, the ones since then would be taken wrong too.
		const rolls = this.last.find((one) => this.roll(one, reading) > ROLLS);
		if (rolls) {
			this.last = [];
			if (this.pointed(rolls).length > 0) this.rolling = rolls;
		}
		if (this.rolling && this.roll(this.rolling, reading) > ROLLED) {
			this.rolling = null;
			this.listen();
		} else if (this.rolling && at - this.rolling.at >= 2 * ROLL_MS) this.rolling = null;
		const sides = this.last.filter((one) => at - one.at >= ROLL_MS).flatMap((one) => this.hear(one));
		this.last = this.last.filter((one) => at - one.at < ROLL_MS);

		const share = (DRIFT_DEG * DEG) ** 2 / STEP ** 2 / 2;
		const was = this.weights;
		this.weights = was.map((weight, i) => {
			const near = was[(i + 1) % COUNT] + was[(i + COUNT - 1) % COUNT];
			return weight + share * (near - 2 * weight);
		});
		this.weigh((heading) => {
			let fits = SQUARE * (axes.reduce((sum, {from, size}) => sum + size * Math.cos(4 * (from + heading)), 0) - 1);
			sides.forEach((from) => {
				fits += FRONT * Math.cos(from + heading) - SIDE * Math.cos(2 * (from + heading));
			});
			return fits;
		});
		if (this.listens > 0) this.listens--;
		else this.stay();
		if (Math.cos(this.heading() - this.listenedAt) < Math.cos(WENT_DEG * DEG)) this.listen();
	}

	/**
	 * That turn was one of an algorithm, which has the cube held so. `wide`: it turned the core too.
	 */
	told(reading: THREE.Quaternion, face: CubeFace, held: Holding, wide: boolean): void {
		if (wide) this.listen();
		const [side] = this.pointed({reading: held.quat, face});
		const [from] = this.pointed({reading, face});
		if (this.listens <= 0 || side === undefined || from === undefined) return;
		this.weigh((heading) => {
			const off = from + heading - side;
			return TOLD * (Math.cos(2 * off) - 1) + TOLD_WAY * (Math.cos(off) - 1);
		});
	}

	/** The likeliest heading (radians). */
	heading(): number {
		const {weights} = this;
		const top = this.top();
		let sum = 0;
		let off = 0;
		for (let i = -6; i <= 6; i++) {
			const weight = weights[(top + i + COUNT) % COUNT];
			sum += weight;
			off += weight * i;
		}
		return (top + off / sum) * STEP;
	}

	private top(): number {
		return this.weights.indexOf(Math.max(...this.weights));
	}

	/** Nothing was lost: it is in its quarter. */
	private stay(): void {
		const top = this.top();
		this.weights = this.weights.map((weight, i) => {
			const off = (i - top + COUNT) % COUNT;
			return Math.min(off, COUNT - off) < HALF ? weight : 0;
		});
	}

	private listen(): void {
		this.listens = LISTENS;
		this.listenedAt = this.heading();
		this.heard = null;
		this.weights = this.weights.map((weight) => weight + LOST / COUNT);
	}

	private weigh(fits: (heading: number) => number): void {
		const after = this.weights.map((weight, i) => weight * (Math.exp(fits(i * STEP)) + STRAY));
		const sum = after.reduce((a, b) => a + b, 0);
		this.weights = after.map((weight) => weight / sum);
	}

	/** Where that side pointed, if that is listened to and new. */
	private hear(turn: Turn): number[] {
		const [from] = this.pointed(turn);
		if (from === undefined || this.listens <= 0) return [];
		const again = this.heard?.face === turn.face && Math.cos(this.heard.from - from) > Math.SQRT1_2;
		this.heard = {face: turn.face, from};
		return again ? [] : [from];
	}

	/** How far the cube rolled with that side (the sine of half of it). */
	private roll({before, face}: Turn, now: THREE.Quaternion): number {
		const [i, j, k] = CORE[face];
		const {x, y, z} = before.clone().conjugate().multiply(now);
		return Math.abs(x * i + y * j + z * k);
	}

	/** Where that side pointed. Nowhere for the top and the bottom. */
	private pointed({reading, face}: Pick<Turn, 'reading' | 'face'>): number[] {
		const {x, y, z} = new THREE.Vector3(...CORE[face]).applyQuaternion(reading);
		return Math.abs(y) < SIDE_HEIGHT ? [Math.atan2(x, z)] : [];
	}
}
