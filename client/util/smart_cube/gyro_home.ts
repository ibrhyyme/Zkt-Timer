/**
 * How the timer's 3D cube stands, from the readings of the cube's gyroscope.
 *
 * A reading says how the cube turned in the sensor's own world, so it is counted from a basis. The
 * first reading gives one that is only a guess: white on top, green in front. A scramble is written
 * for exactly that holding, so once a few of its moves came right with the cube held one way, that
 * way is it: the basis is taken anew, once per scramble. That also takes out what the sensor lost.
 *
 * On a cube whose sensor feels gravity (`upright`, a GAN i4) the tilt is always the cube's own and
 * only the heading is counted.
 *
 * Pure (three.js math only), so it is tested in node.
 */
import * as THREE from 'three';

const DEG = Math.PI / 180;

/**
 * This many moves of the scramble in a row, each with the cube held within AGREE_DEG of their mean.
 * Measured on recorded scrambles: with 5 and 20 some never agree, and a cube linked wrong stays wrong.
 */
export const MOVES = 4;
export const AGREE_DEG = 30;
/** The hand's own: less than this is not worth moving the cube on the screen for. */
const HAND_DEG = 15;
/** The most the sensor loses from one scramble to the next (trainer/gyro_view.ts). Further off, the cube is held another way. */
const SLIP_DEG = 60;
/** Tipped further than this, white is not on top. */
const TIPPED_DEG = 45;
/** The hand moves the cube while it turns: a move counts with the calmest reading this long before it. */
const BEFORE_MOVE_MS = 600;
const CALM_MS = 180;

interface Reading {
	quat: THREE.Quaternion;
	at: number;
	/** The most it moved in the CALM_MS before (radians). */
	moved: number;
}

/** The part of a rotation that turns around the vertical. */
const headingOf = ({y, w}: THREE.Quaternion) =>
	Math.hypot(y, w) < 1e-6 ? new THREE.Quaternion() : new THREE.Quaternion(0, y, 0, w).normalize();

/** Where green looks, as a turn around the vertical. Steady with yellow on top too, where headingOf jumps with the hand's trembling. */
function facingOf(quat: THREE.Quaternion): THREE.Quaternion {
	const {x, z} = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
	// Green looks up or down: it has no side to look to, and headingOf is steady there.
	return Math.hypot(x, z) < 0.5 ? headingOf(quat) : new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(x, z));
}

export class GyroHome {
	/** basis · reading = how the cube stands, turned from white on top and green in front. */
	private basis: THREE.Quaternion | null = null;
	private upright = false;
	private recent: Reading[] = [];
	/** The member pressed the button: the cube was held as drawn then. */
	private pressed = false;
	private done = 0;
	private moves: Reading[] = [];
	private aligned = false;

	/** The cube is held with white on top and green in front now, the member says. How to draw it from here on. */
	press(): THREE.Quaternion {
		this.recent = this.recent.slice(-1);
		this.moves = [];
		this.basis = null;
		this.pressed = true;
		this.aligned = false;
		const [last] = this.recent;
		if (!last || !this.upright) return new THREE.Quaternion();
		// A sensor that feels gravity knows better what is on top: only the front is taken from the member.
		this.basis = facingOf(last.quat).conjugate();
		const stance = this.basis.clone().multiply(last.quat);
		// White is not on top: the front is a guess, a scramble may put it right.
		this.pressed = stance.angleTo(new THREE.Quaternion()) <= TIPPED_DEG * DEG;
		return stance;
	}

	/** Another link: what the member and the scramble said was about the sensor's world before it. */
	linked(): void {
		this.recent = [];
		this.moves = [];
		this.pressed = false;
		this.aligned = false;
	}

	/** How the cube stands. `upright`: the sensor feels gravity, its vertical is the real one. */
	read(quat: THREE.Quaternion, at: number, upright = false): THREE.Quaternion {
		while (this.recent.length > 0 && at - this.recent[0].at > BEFORE_MOVE_MS + CALM_MS) this.recent.shift();
		const before = this.recent.filter((reading) => at - reading.at <= CALM_MS);
		const moved = before.length ? Math.max(...before.map((reading) => reading.quat.angleTo(quat))) : Infinity;
		this.recent.push({quat, at, moved});
		// Another kind of cube: the basis was counted in the world of the one before.
		if (upright !== this.upright) this.basis = null;
		this.upright = upright;
		// A solved cube lies with yellow on top: only where green looks is steady then.
		if (!this.basis) this.basis = (upright ? facingOf(quat) : quat.clone()).conjugate();
		return this.basis.clone().multiply(quat);
	}

	/**
	 * So many moves of the scramble are done. When that moves the cube on the screen: how it stands
	 * now. A wrong move does not come here, and one that was taken back begins the count anew.
	 */
	scrambled(done: number, at: number): THREE.Quaternion | null {
		if (done === 0) this.aligned = false;
		if (done < this.done || done === 0) this.moves = [];
		const more = done > this.done;
		this.done = done;
		if (!more || this.aligned || !this.basis) return null;

		const held = this.calmest(at);
		// The same reading again says nothing new: the moves came faster than the readings.
		if (!held || held === this.moves[this.moves.length - 1]) return null;
		this.moves = [...this.moves, held].slice(-MOVES);
		if (this.moves.length < MOVES) return null;

		const mean = meanOf(this.moves.map(({quat}) => quat));
		if (this.moves.some(({quat}) => quat.angleTo(mean) > AGREE_DEG * DEG)) return null;
		const stands = this.basis.clone().multiply(mean);
		const turned = this.upright ? headingOf(stands) : stands;
		// On a sensor that feels gravity, what is left is the tilt. White is not on top: the front is not known.
		if (turned.angleTo(stands) > TIPPED_DEG * DEG) return null;
		this.aligned = true;
		const off = turned.angleTo(new THREE.Quaternion()) / DEG;
		if (off < HAND_DEG || (this.pressed && off > SLIP_DEG)) return null;
		this.basis = (this.upright ? headingOf(mean) : mean).conjugate();
		return this.basis.clone().multiply(this.recent[this.recent.length - 1].quat);
	}

	private calmest(at: number): Reading | null {
		let best: Reading | null = null;
		for (const reading of this.recent) {
			if (at - reading.at <= BEFORE_MOVE_MS && (!best || reading.moved <= best.moved)) best = reading;
		}
		return best;
	}
}

/** The mean of rotations that are near to each other. */
function meanOf(quats: THREE.Quaternion[]): THREE.Quaternion {
	const sum = new THREE.Vector4(0, 0, 0, 0);
	for (const {x, y, z, w} of quats) {
		const side = x * quats[0].x + y * quats[0].y + z * quats[0].z + w * quats[0].w < 0 ? -1 : 1;
		sum.add(new THREE.Vector4(x, y, z, w).multiplyScalar(side));
	}
	sum.normalize();
	return new THREE.Quaternion(sum.x, sum.y, sum.z, sum.w);
}
