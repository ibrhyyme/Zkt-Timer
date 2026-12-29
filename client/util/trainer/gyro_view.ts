/**
 * How the trainer's 3D cube stands, from the readings of the cube's gyroscope.
 *
 * A reading says how the cube turned in the sensor's own world, so it is counted from a basis: how
 * that world lies around the solver. The basis is kept from case to case. It used to be taken anew
 * at every load, 150 ms after the last turn, when a fast solver's cube is tilted: that tilt became
 * level for the whole next case.
 *
 * On a cube whose sensor feels gravity (`upright`, a GAN i4) only the heading is unknown: which way
 * the solver sits. The tilt is always the cube's own, so the colour on top of the drawn cube is the
 * one on top in the hand. The heading is learned once: the member is asked to hold the cube as the
 * case is shown, and where the algorithm begins it is taken to be held so. With the first case that is
 * followed to its end that is known, and from then on the screen shows the cube in the hand, however
 * it is turned to look at a side.
 *
 * On the others a basis has to be a moment when the whole holding was known: the first turn. Until
 * then the case stands still, as drawn.
 *
 * Nothing keeps the heading right: a GAN i4 loses part of a fast slice turn and stands 20 to 45
 * degrees to the side after one H or Z perm. Only that is taken out between cases. A quarter turn is
 * never the sensor's, it is the hand's: the cube is held with another front than the case is shown.
 *
 * Pure (three.js math only), so it is tested in node.
 */
import * as THREE from 'three';
import {sameHolding, tippedTo, type Holding} from './holding';
import type {CubeFace} from '../../components/trainer/types';

const DEG = Math.PI / 180;
const QUARTER = Math.PI / 2;
const VERTICAL = new THREE.Vector3(0, 1, 0);

/**
 * A hand is hardly ever still: between turns a real one moves the cube 27 degrees in CALM_MS
 * (median), the calmest tenth of the time 9. The sensor needs up to half a second after a fast slice.
 */
const CALM_DEG = 10;
const CALM_MS = 180;
/** At rest: another colour on top is no passing look. */
const REST_MS = 600;
/** Held ready, as asked, and no look at a side: 5 of 28 looks before a first turn took longer (none ended in the next half second). */
const READY_MS = 1500;
/** Lying on the desk: a hand kept a cube within 1.5 degrees for 3.2 seconds at most, on the desk it was 21 and more. */
const LYING_DEG = 2;
const LYING_MS = 4000;
/** How far back the reading before a turn may be. A wide first turn has turned the core by the time it is reported. */
const BEFORE_TURN_MS = 600;
/**
 * And how short a time it takes the hand to make one. The cube was turned in the hand since a reading that
 * is further than this from how it stood then: of 83 first turns of a recorded GAN i4 that were 5.
 */
const TURN_MS = 150;
const AWAY_DEG = 45;
/** The hand's own heading. Less than this is not worth moving the cube on the screen for. */
const HAND_DEG = 15;
/**
 * The most the sensor loses in one case, the hand's own heading with it (46 was the most seen).
 * Further off, the hand turned the cube (78 to 122 degrees). This near to it, the first turn decides.
 */
const SLIP_DEG = 60;
const UNSURE_DEG = 10;
/** The front can be told only this near to it, right after the last turn, and so can the top (9 of 10 recorded turns were). */
const FRONT_DEG = 30;
/** Tipped further than this from how it should stand, the cube says nothing about its heading. */
const TIPPED_DEG = 45;

interface Moment {
	quat: THREE.Quaternion;
	at: number;
}

interface Reading extends Moment {
	/** The most it moved in the CALM_MS before (degrees), Infinity when that is not known yet. */
	moved: number;
}

/** Where up is for the core (upright sensors only). */
const upIn = (reading: THREE.Quaternion) => VERTICAL.clone().applyQuaternion(reading.clone().conjugate());

/** The core's face that is on top (upright sensors only). */
function topOf(reading: THREE.Quaternion): CubeFace {
	const {x, y, z} = upIn(reading);
	const most = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
	if (Math.abs(y) === most) return y > 0 ? 'U' : 'D';
	if (Math.abs(x) === most) return x > 0 ? 'R' : 'L';
	return z > 0 ? 'F' : 'B';
}

/** The quarter turns in a heading that is off by this much, the rest of it is the sensor's. */
const quartersIn = (heading: number) =>
	Math.abs(heading) <= SLIP_DEG * DEG ? 0 : Math.round(heading / QUARTER) * QUARTER;

export class GyroView {
	/** basis · reading = where the cube's core points for the solver. */
	private basis: THREE.Quaternion | null = null;
	private reading: THREE.Quaternion | null = null;
	private recent: Reading[] = [];
	private upright = false;
	/** No turn was made yet since the cube came or the button was pressed. */
	private provisional = true;
	/** Before the first turn: it was taken to stand as the case does, when it came to be calm with that colour on top. */
	private settled = false;
	/** How far it was turned when it was last taken so for being held READY_MS: it was a long look if it comes back. */
	private aside = 0;
	/** The cube has been calm, and has not moved at all, since these readings. */
	private calm: Moment | null = null;
	private still: Moment | null = null;
	/** It lay on the desk and was not picked up yet. */
	private lay = false;
	/** The cube right before the turn the algorithm was begun with. */
	private start: THREE.Quaternion | null = null;
	/** An algorithm was followed to its end since then: the heading is known, only the button makes it unknown. */
	private known = false;
	/** The member is asked to hold the cube as the case is shown. */
	private asking = true;
	/** The face on top since the cube came to rest, null while it is turned to another one. */
	private restTop: CubeFace | null = null;
	/** A case was loaded and no turn made yet; its heading was not looked at since. */
	private waiting = false;
	private due = false;
	/** The heading as the case was loaded, all of it the sensor's: the last one had many slices. What is added since is the hand's. */
	private slipped = 0;

	/**
	 * `starts`: how the cube may be held as the first turn is made, the way the case is shown first.
	 * An algorithm can begin with a cube rotation, which only the gyroscope sees (startHoldings).
	 */
	constructor(private starts: Holding[]) {}

	/** It is not known how the cube is held: it came just now, or the member pressed the button. */
	reset(starts: Holding[]): void {
		this.starts = starts;
		this.basis = null;
		this.provisional = true;
		this.settled = false;
		this.aside = 0;
		this.start = null;
		this.known = false;
		this.asking = true;
		this.recent = [];
	}

	/**
	 * A case was loaded. The basis stays. `left`: the last one left the cube held in the first of
	 * these, else that is only how the case is shown. `sliced`: it had many slices, so the sensor
	 * can have lost more than SLIP_DEG.
	 */
	load(starts: Holding[], left: boolean, sliced = false): void {
		if (this.provisional && !sameHolding(starts[0], this.starts[0])) this.reset(starts);
		this.starts = starts;
		this.slipped = left && sliced && this.basis && this.reading ? this.offFrom(starts[0], this.reading).heading : 0;
		this.asking = !left;
		this.waiting = true;
		this.due = true;
		this.recent = [];
	}

	/** `upright`: the sensor feels gravity, its vertical is the real one. */
	read(quat: THREE.Quaternion, at: number, upright = false): void {
		while (this.recent.length > 0 && at - this.recent[0].at > BEFORE_TURN_MS + CALM_MS) this.recent.shift();
		const moved = this.movedIn(CALM_MS, quat, at);
		const atRest = moved <= CALM_DEG && this.movedIn(REST_MS, quat, at) <= CALM_DEG;
		this.recent.push({quat, at, moved});
		this.reading = quat;
		this.upright = upright;
		if (!this.calm || this.calm.quat.angleTo(quat) > CALM_DEG * DEG) this.calm = {quat, at};
		if (!this.still || this.still.quat.angleTo(quat) > LYING_DEG * DEG) {
			if (this.still && at - this.still.at >= LYING_MS) this.lay = true;
			this.still = {quat, at};
		}

		if (atRest && upright) this.restTop = topOf(quat);
		else if (this.restTop && this.restTop !== topOf(quat)) this.restTop = null;
		if (!this.basis) this.begin(quat);
		else if (moved > CALM_DEG) {
			if (this.lay) this.settled = false;
			this.lay = false;
		} else if (!this.provisional) this.check(quat, atRest);
		else if (upright) {
			// Picked up from the desk, or turned over and back: it is held anew. A short rest can be a look at a side.
			if (topOf(quat) !== this.starts[0].topFace) this.settled = false;
			else if (!this.settled) this.settle(quat, [this.starts[0]]);
			else {
				const {heading} = this.offFrom(this.starts[0], quat);
				const ready = at - this.calm.at >= READY_MS;
				const back = this.aside !== 0 && Math.cos(heading + this.aside) >= Math.cos(FRONT_DEG * DEG);
				if (Math.abs(heading) > HAND_DEG * DEG && (ready || back) && this.settle(quat, [this.starts[0]])) {
					this.aside = back ? 0 : heading;
				}
			}
		}
	}

	/**
	 * A turn. `begins`: nothing of the algorithm is done, it may begin with this one. That says that the
	 * cube is in the hand, ready to solve. As long as the heading is not known, it (on a sensor without
	 * gravity the whole basis, the first time) is taken from the calmest reading before that turn: a
	 * turn made by mistake is taken back, and the algorithm begins anew. The other turns change nothing.
	 *
	 * True when the cube may be held with another front than shown: seen so, or nothing is known.
	 */
	turned(at: number, begins: boolean): boolean {
		let doubt = this.isAsking();
		this.asking = false;
		this.waiting = false;
		if (!this.basis || !this.reading || !(begins || this.provisional)) return doubt;
		const before = this.calmest(at);
		if (begins) this.start = before;
		if (this.known) {
			const near = this.nearest(before, this.starts);
			if (near && this.turnedBy(near.heading)) doubt = true;
			if (near && this.due) this.takeSlipOut(near.heading);
		} else if (this.provisional && !this.upright) this.countFrom(before);
		// As the case is shown, if that can be.
		else if (this.settled || !this.settle(before, [this.starts[0]])) this.settle(before, this.starts);
		this.provisional = false;
		this.due = false;
		return doubt;
	}

	/**
	 * The case turned out to be held another way than shown (`was`): it was begun in one of `starts`,
	 * and stands as `now`. Where gravity is felt, the reading at the start says how far to turn.
	 * Else either the cube was turned in the hand to get there, and the basis still holds, or it was
	 * held this way all along: the one that has the cube stand as it must now is right. Once the
	 * heading is known, it holds.
	 */
	showAs(starts: Holding[], was: Holding, now: Holding): void {
		const [holding] = starts;
		if (!this.basis || !this.reading) {
			this.starts = starts;
			return;
		}
		if (this.known) return;
		if (this.upright) {
			this.begunIn(starts);
			return;
		}
		const {basis, reading} = this;
		const allAlong = holding.quat.clone().multiply(was.quat.clone().conjugate()).multiply(basis);
		const off = (from: THREE.Quaternion) => from.clone().multiply(reading).angleTo(now.quat);
		if (off(allAlong) < off(basis)) this.basis = allAlong;
	}

	/**
	 * The algorithm was followed to its end, begun with the cube held in one of these: now the heading
	 * is known. `tells`: its turns can be made with this front only (tellsFront), so they are right
	 * where a known heading says another one. How the cube is held at the end says less: a hand turns
	 * it on the way.
	 */
	followed(starts: Holding[], tells: boolean): void {
		if (!this.basis || !this.start) return;
		if (tells || (!this.known && this.upright)) this.begunIn(starts);
		this.known = true;
	}

	/** Turns the heading by the quarters that were missing when the algorithm was begun in one of these. */
	private begunIn(starts: Holding[]): void {
		const near = this.start && this.nearest(this.start, starts);
		if (near) this.turnBasis(quartersIn(near.heading));
	}

	/** The one of these the cube is held in (`then`: was held in as the algorithm was begun), null when that cannot be told. */
	heldAs(holdings: Holding[], then = false): Holding | null {
		const reading = then ? this.start : this.reading;
		if (!this.known || !reading) return null;
		return (
			holdings.find((holding) => {
				const {heading, tilt} = this.offFrom(holding, reading);
				return Math.abs(heading) <= FRONT_DEG * DEG && tilt <= TIPPED_DEG * DEG;
			}) ?? null
		);
	}

	/** The core's face that is on top now, null where the sensor does not feel gravity or the cube leans too far to tell. */
	topNow(): CubeFace | null {
		if (!this.upright || !this.reading) return null;
		const {x, y, z} = upIn(this.reading);
		const most = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
		return most >= Math.cos(FRONT_DEG * DEG) ? topOf(this.reading) : null;
	}

	/** Should the member be asked to hold the cube as the case is shown? Not known to be, or seen not to be. */
	isAsking(): boolean {
		return this.asking && !(this.known && this.due);
	}

	/** How a cube drawn in this holding stands, null before any reading. */
	orientation(shown: Holding): THREE.Quaternion | null {
		if (!this.basis || !this.reading) return null;
		if (this.provisional && !this.upright) return new THREE.Quaternion();
		return this.basis.clone().multiply(this.reading).multiply(shown.quat.clone().conjugate());
	}

	/**
	 * The case is drawn in the holding `shown` instead of `was`, the cube in the hand did not move for
	 * it: how far the cube on the screen, which stands as `drawn`, goes along about its own axes, so
	 * that only its colours change. Null when it stands right as it is: the heading was learned with it.
	 */
	redrawn(drawn: THREE.Quaternion, was: Holding, shown: Holding): THREE.Quaternion | null {
		const stance = this.orientation(shown);
		if (!stance) return null;
		const turn = was.quat.clone().multiply(shown.quat.clone().conjugate());
		return drawn.clone().multiply(turn).angleTo(stance) < drawn.angleTo(stance) ? turn : null;
	}

	/**
	 * The colour that has to come on top for a case that starts in one of these holdings, once the
	 * cube rests with another one there. Null when it is on top, or the sensor cannot tell.
	 */
	getMissingTop(starts: Holding[]): CubeFace | null {
		const {restTop} = this;
		return restTop && starts.every(({topFace}) => topFace !== restTop) ? starts[0].topFace : null;
	}

	/** The first reading. */
	private begin(quat: THREE.Quaternion): void {
		if (!this.upright) {
			this.countFrom(quat);
			return;
		}
		this.basis = new THREE.Quaternion();
		if (this.settle(quat, [this.starts[0]])) return;
		// Another colour is on top, the front cannot be told: as if the case was tipped over to there.
		this.turnBasis(this.offFrom(tippedTo(this.starts[0], topOf(quat)), quat).heading);
	}

	/** The cube is taken to be held in the nearest of these. False when it has another colour on top. */
	private settle(quat: THREE.Quaternion, holdings: Holding[]): boolean {
		const near = this.nearest(quat, holdings);
		if (!near) return false;
		this.turnBasis(near.heading);
		this.settled = true;
		return true;
	}

	/** A calm reading of a case: the sensor's error once, and is the cube held as the case is shown? */
	private check(quat: THREE.Quaternion, atRest: boolean): void {
		const near = this.waiting && this.nearest(quat, this.starts);
		if (!near) return;
		const first = this.due;
		const turned = this.turnedBy(near.heading);
		if (first) {
			if (Math.abs(Math.abs(near.heading - this.slipped) / DEG - SLIP_DEG) < UNSURE_DEG) return;
			this.takeSlipOut(near.heading);
			this.due = false;
		}
		if (!this.known) return;
		if (!turned) this.asking = false;
		// It came so, or it stays so: not a look at a side of the case.
		else if (first || atRest) this.asking = true;
	}

	private countFrom(reading: THREE.Quaternion): void {
		this.basis = this.starts[0].quat.clone().multiply(reading.clone().conjugate());
	}

	private movedIn(ms: number, quat: THREE.Quaternion, at: number): number {
		let moved = 0;
		for (let i = this.recent.length - 1; i >= 0; i--) {
			moved = Math.max(moved, this.recent[i].quat.angleTo(quat) / DEG);
			if (at - this.recent[i].at >= ms) return moved;
		}
		return Infinity;
	}

	private calmest(at: number): THREE.Quaternion {
		const held = [...this.recent].reverse().find((reading) => at - reading.at >= TURN_MS);
		let best: Reading | null = null;
		for (const reading of this.recent) {
			if (reading.moved === Infinity || at - reading.at > BEFORE_TURN_MS) continue;
			if (held && reading.quat.angleTo(held.quat) > AWAY_DEG * DEG) continue;
			if (!best || reading.moved <= best.moved) best = reading;
		}
		return best?.quat ?? (this.reading as THREE.Quaternion);
	}

	/** The quarters of a heading that are the hand's. */
	private turnedBy(heading: number): number {
		return quartersIn(heading - this.slipped);
	}

	/** Takes the sensor's error in the heading out. */
	private takeSlipOut(heading: number): void {
		const slip = heading - this.turnedBy(heading);
		if (Math.abs(slip) > HAND_DEG * DEG) this.turnBasis(slip);
		this.slipped = 0;
	}

	/** The holding this reading is nearest to, null when it is tipped too far from all of them. */
	private nearest(quat: THREE.Quaternion, holdings: Holding[]): {heading: number; tilt: number} | null {
		const near = holdings
			.map((holding) => this.offFrom(holding, quat))
			.filter(({tilt}) => tilt <= TIPPED_DEG * DEG)
			.sort((a, b) => Math.abs(a.heading) - Math.abs(b.heading));
		return near[0] ?? null;
	}

	/** What the sensor's world is off by for a cube in this holding: a turn around its vertical, and the tilt left. */
	private offFrom(holding: Holding, quat: THREE.Quaternion): {heading: number; tilt: number} {
		const off = (this.basis as THREE.Quaternion)
			.clone()
			.conjugate()
			.multiply(holding.quat)
			.multiply(quat.clone().conjugate());
		const side = off.w < 0 ? -1 : 1;
		return {
			heading: 2 * Math.atan2(side * off.y, side * off.w),
			tilt: 2 * Math.acos(Math.min(1, Math.hypot(off.w, off.y))),
		};
	}

	private turnBasis(heading: number): void {
		this.basis!.multiply(new THREE.Quaternion().setFromAxisAngle(VERTICAL, heading));
	}
}
