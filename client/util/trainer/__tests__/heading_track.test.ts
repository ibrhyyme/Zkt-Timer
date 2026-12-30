import * as THREE from 'three';
import {HeadingTrack} from '../heading_track';
import {holdingAfter, holdingFor, type Holding} from '../holding';
import type {CubeFace} from '../../../components/trainer/types';

const DEG = Math.PI / 180;
const yaw = (deg: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), deg * DEG);
const HELD = holdingFor('D', 'B');
/** The core's face on this side of the hand. */
const faceOn = (side: string, {side: sides}: Holding) =>
	(Object.keys(sides) as CubeFace[]).find((face) => sides[face] === side) as CubeFace;

/** A solver whose sensor loses its direction, `off` how far the track is from it. */
class Solver {
	heading = 0;
	at = 0;
	readonly track = new HeadingTrack(0);

	/** One side turned, `tells` when no algorithm says which. */
	turn(side: string, held = HELD, tells = true, leaning = 0, slice = false): void {
		this.at += slice ? 10 : 160;
		this.track.turned(yaw(leaning - this.heading).multiply(held.quat), tells ? faceOn(side, held) : null, slice, this.at);
	}
	off(): number {
		const off = this.track.heading() / DEG - this.heading;
		return Math.abs(((off % 360) + 540) % 360 - 180);
	}
}
const PAIR = ['R', 'U', 'R', 'U', 'R', 'U', 'L', 'U', 'L'];

it('a slow drift does not add up over 200 pairs', () => {
	const solver = new Solver();
	for (let pair = 0; pair < 200; pair++) {
		PAIR.forEach((side) => solver.turn(side, HELD, true, 12 * Math.sin(solver.at)));
		solver.heading += pair % 3 ? 6 : -1;
		expect(solver.off()).toBeLessThan(18);
	}
});

it('a quarter that was lost with a slice is found again where the sides tell', () => {
	const solver = new Solver();
	for (let pair = 0; pair < 20; pair++) PAIR.forEach((side) => solver.turn(side));
	solver.turn('F');
	solver.turn('B', HELD, true, 0, true);
	solver.heading = 90;
	for (let pair = 0; pair < 8; pair++) PAIR.forEach((side) => solver.turn(side));
	expect(solver.off()).toBeLessThan(5);
});

it('an algorithm says which side it turns: a quarter lost with its wide turns is found at once', () => {
	const solver = new Solver();
	const play = (side: string, wide = false) => {
		solver.turn(side, HELD, false);
		solver.track.told(yaw(-solver.heading).multiply(HELD.quat), faceOn(side, HELD), HELD, wide);
	};
	for (let i = 0; i < 30; i++) play(PAIR[i % 9]);
	play('R', true);
	solver.heading = 90;
	for (const side of ['R', 'U', 'R', 'U', 'F', 'R', 'U', 'R', 'U', 'R', 'F']) play(side);
	expect(solver.off()).toBeLessThan(5);
});

it('with an algorithm only what is less than half a quarter: the front is known from its turns', () => {
	const solver = new Solver();
	solver.heading = 20;
	for (let i = 0; i < 30; i++) solver.turn(PAIR[i % 9], HELD, false);
	expect(solver.off()).toBeLessThan(5);
	solver.heading += 90;
	for (let i = 0; i < 60; i++) solver.turn(PAIR[i % 9], HELD, false);
	expect(Math.round(solver.off() / 90)).toBe(1);
});

it('wide and slice turns are no sign of another front', () => {
	const solver = new Solver();
	const wide = holdingAfter(HELD, ['f']);
	const slice = holdingAfter(HELD, ['S']);
	for (let pair = 0; pair < 60; pair++) {
		// f is reported as a turn of the back, and turns the cube in the hand.
		solver.turn('B');
		solver.turn('R', wide);
		solver.turn('U', wide);
		solver.turn('B', wide);
		solver.turn('U');
		solver.turn('F');
		solver.turn('B', HELD, true, 0, true);
		solver.turn('R', slice);
		expect(solver.off()).toBeLessThan(18);
	}
});

it('a sensor that is calm is not turned by the turns alone: pairs made with the front only', () => {
	const solver = new Solver();
	for (let pair = 0; pair < 40; pair++) {
		['F', 'U', 'F'].forEach((side) => solver.turn(side, HELD, true, 15 * Math.sin(solver.at)));
		expect(solver.off()).toBeLessThan(18);
	}
});

it('nor by a cube that is turned to the side little by little, and back at once', () => {
	const solver = new Solver();
	for (let round = 0; round < 10; round++) {
		for (let pair = 0; pair < 8; pair++) PAIR.forEach((side) => solver.turn(side));
		for (let lean = 0; lean < 70; lean += 4) solver.turn(PAIR[lean % 9], HELD, true, lean);
	}
	for (let pair = 0; pair < 8; pair++) PAIR.forEach((side) => solver.turn(side));
	expect(solver.off()).toBeLessThan(5);
});
