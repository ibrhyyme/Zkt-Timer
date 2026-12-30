import * as THREE from 'three';
import {GyroView} from '../gyro_view';
import {CORE_HOLDING, holdingAfter, holdingFor, holdingsWithTop, startHoldings, type Holding} from '../holding';
import {decodeGyroSamples} from '../../../../shared/smart_cube/gyro_codec';
import zperm from '../../../../shared/smart_cube/__tests__/fixtures/gani4_zperm_solve.json';

const DEG = Math.PI / 180;
const turn = (x: number, y: number, z: number, deg: number) =>
	new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z).normalize(), deg * DEG);
const LEVEL = new THREE.Quaternion();
const PITCHED = turn(1, 0, 0, 35);
const yaw = (deg: number) => turn(0, 1, 0, deg);

/** A sensor whose heading starts anywhere, read every 90 ms. `upright`: it feels gravity. */
class Hand {
	at = 0;
	private heading = 130;

	constructor(
		private readonly gyro: GyroView,
		public held: Holding = CORE_HOLDING,
		private readonly upright = true
	) {}

	/** The hand holds the cube this far from straight for so long. */
	keep(pose: THREE.Quaternion, ms: number): void {
		for (const end = this.at + ms; this.at < end; ) this.read(pose);
	}
	/** From one pose to another, never calm on the way. */
	move(from: THREE.Quaternion, to: THREE.Quaternion, ms: number): void {
		for (let i = 1, n = Math.round(ms / 90); i <= n; i++) this.read(from.clone().slerp(to, i / n));
	}
	read(pose: THREE.Quaternion): void {
		this.at += 90;
		this.gyro.read(yaw(this.heading).multiply(pose).multiply(this.held.quat), this.at, this.upright);
	}
	slip(deg: number): void {
		this.heading += deg;
	}
	/** `begins`: the algorithm may begin with this turn. */
	turned(begins = true): boolean {
		return this.gyro.turned(this.at + 20, begins);
	}
	/** With a slice. */
	lose(deg: number): void {
		this.slices(1);
		this.slip(deg);
	}
	/** Quarters of a slice, fast ones. */
	slices(count: number): void {
		for (let i = 0; i < count; i++) {
			this.at += 90;
			this.gyro.turned(this.at, false, 'R');
			this.gyro.turned(this.at + 10, false, 'L');
		}
	}
	/** How far the drawn cube is from the one in the hand. */
	off(pose: THREE.Quaternion, shown = this.held): number {
		const drawn = this.gyro.orientation(shown)!.multiply(shown.quat);
		return drawn.angleTo(pose.clone().multiply(this.held.quat)) / DEG;
	}
}

/** The first case was solved with the cube held level. */
function underWay(held: Holding = CORE_HOLDING, upright = true) {
	const gyro = new GyroView([held]);
	const hand = new Hand(gyro, held, upright);
	hand.keep(LEVEL, 500);
	hand.turned();
	return {gyro, hand};
}

describe('the basis is kept from case to case', () => {
	it('a cube tilted as the next case loads is shown tilted, and level once it is', () => {
		const {gyro, hand} = underWay();
		hand.keep(PITCHED, 180);
		gyro.load([hand.held], true, {solved: true, followed: true});
		hand.keep(PITCHED, 400);
		expect(hand.off(PITCHED)).toBeLessThan(1);
		hand.turned();
		hand.keep(LEVEL, 300);
		expect(hand.off(LEVEL)).toBeLessThan(1);
	});

	it.each(['x', 'M', 'r', "d'", 'x y', 'S', "f'"])('the turns of %s are in the readings already', (move) => {
		const {gyro, hand} = underWay();
		hand.held = holdingAfter(hand.held, [move]);
		gyro.load([hand.held], true, {solved: true, followed: true});
		hand.keep(PITCHED, 400);
		expect(hand.off(PITCHED)).toBeLessThan(1);
	});

	it('the button counts anew', () => {
		const {gyro, hand} = underWay();
		hand.keep(yaw(80), 300);
		gyro.reset([hand.held]);
		hand.read(yaw(80));
		expect(drawn(gyro, hand.held)).toBeLessThan(1);
	});

	it.each([true, false])('the first turn after a slice: as the sensor stands then (upright %s)', (upright) => {
		const {gyro, hand} = underWay(CORE_HOLDING, upright);
		hand.held = holdingAfter(hand.held, ['M']);
		hand.slip(30);
		gyro.load([hand.held], true, {solved: true, followed: true});
		hand.keep(PITCHED, 400);
		hand.turned();
		expect(hand.off(PITCHED)).toBeLessThan(1);
	});
});

/** How far the case on the screen is from standing straight. */
const drawn = (gyro: GyroView, shown: Holding) => gyro.orientation(shown)!.angleTo(LEVEL) / DEG;

describe('the cube comes: how it is held is not known yet', () => {
	const YELLOW = holdingFor('D', 'B');
	/** Red on top, white in front, and the other ways it may lie in the hand. */
	const ANYHOW = [holdingFor('R', 'U'), holdingFor('U', 'F'), holdingFor('F', 'D'), holdingFor('L', 'B'), holdingFor('B', 'R')];
	const topDrawn = (gyro: GyroView, face: Holding['topFace']) => {
		const core = {R: [1, 0, 0], L: [-1, 0, 0], U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1]}[face];
		const drawnAt = new THREE.Vector3(...core).applyQuaternion(YELLOW.quat).applyQuaternion(gyro.orientation(YELLOW)!);
		return Math.round(drawnAt.y * 100) / 100;
	};

	it.each(ANYHOW)('the colour on top in the hand is on top on the screen ($topFace $frontFace)', (held) => {
		const gyro = new GyroView([YELLOW]);
		const hand = new Hand(gyro, held);
		hand.read(LEVEL);
		expect(topDrawn(gyro, held.topFace)).toBe(1);
		hand.keep(PITCHED, 400);
		expect(topDrawn(gyro, held.topFace)).toBe(Math.round(Math.cos(35 * DEG) * 100) / 100);
	});

	describe.each(ANYHOW)('from $topFace on top, $frontFace in front', (held) => {
		it.each(['B', 'R', 'F', 'L'] as const)('to yellow on top, %s in front: the case stands straight', (front) => {
			const gyro = new GyroView([YELLOW]);
			const hand = new Hand(gyro, held);
			hand.keep(turn(1, 1, 0, 12), 900);
			// Turned over in the hand: the readings go from one to the other.
			const from = held.quat.clone();
			const to = yaw(20).multiply(holdingFor('D', front).quat);
			for (let i = 1; i <= 6; i++) {
				hand.held = {...held, quat: from.clone().slerp(to, i / 6)};
				hand.read(LEVEL);
			}
			hand.keep(LEVEL, 270);
			expect(drawn(gyro, YELLOW)).toBeLessThan(1);
		});
	});

	it('a look at the side of the case is only a look', () => {
		const gyro = new GyroView([YELLOW]);
		const hand = new Hand(gyro, YELLOW);
		hand.keep(LEVEL, 700);
		hand.move(LEVEL, yaw(70), 270);
		hand.keep(yaw(70), 1200);
		expect(Math.round(drawn(gyro, YELLOW))).toBe(70);
		hand.move(yaw(70), LEVEL, 270);
		expect(drawn(gyro, YELLOW)).toBeLessThan(1);
	});

	it('turned to the front that is asked for, and held so: straight again', () => {
		const gyro = new GyroView([YELLOW]);
		const hand = new Hand(gyro, YELLOW);
		hand.keep(LEVEL, 700);
		hand.move(LEVEL, yaw(90), 270);
		hand.keep(yaw(90), 1700);
		expect(drawn(gyro, YELLOW)).toBeLessThan(1);
		// The hand's own lean is no reason to turn the cube on the screen.
		hand.keep(yaw(80), 3000);
		expect(Math.round(drawn(gyro, YELLOW))).toBe(10);
	});

	it.each([90, 175, 185])('a look too long to be told from that: straight at once when it comes back (%d degrees)', (side) => {
		const gyro = new GyroView([YELLOW]);
		const hand = new Hand(gyro, YELLOW);
		hand.keep(LEVEL, 700);
		for (let i = 0; i < 2; i++) {
			hand.move(LEVEL, yaw(side), 360);
			hand.keep(yaw(side), 900);
			expect(Math.round(drawn(gyro, YELLOW))).toBe(Math.min(side, 360 - side));
			hand.keep(yaw(side), 900);
			expect(drawn(gyro, YELLOW)).toBeLessThan(1);
			hand.move(yaw(side), LEVEL, 360);
			hand.keep(LEVEL, 270);
			expect(drawn(gyro, YELLOW)).toBeLessThan(1);
		}
	});

	it('turned over and back, with another front: picked up anew, straight again', () => {
		const gyro = new GyroView([YELLOW]);
		const hand = new Hand(gyro, YELLOW);
		hand.keep(LEVEL, 700);
		hand.held = holdingFor('U', 'F');
		hand.keep(LEVEL, 400);
		hand.held = holdingFor('D', 'R');
		hand.keep(LEVEL, 300);
		expect(drawn(gyro, YELLOW)).toBeLessThan(1);
	});

	it('a turn made by mistake with the cube still aside: straight where the algorithm begins', () => {
		const gyro = new GyroView([YELLOW]);
		const hand = new Hand(gyro, YELLOW);
		hand.keep(yaw(90), 700);
		hand.turned();
		hand.turned(false);
		hand.move(yaw(90), LEVEL, 270);
		hand.keep(LEVEL, 270);
		expect(hand.off(LEVEL)).toBeGreaterThan(80);
		hand.turned();
		expect(hand.off(LEVEL)).toBeLessThan(1);
		hand.move(LEVEL, yaw(80), 270);
		hand.keep(yaw(80), 270);
		hand.turned(false);
		// One turn of a cube held aside says next to nothing.
		expect(hand.off(yaw(80))).toBeLessThan(3);
	});

	it('from the desk to the hand and at once the first turn: taken from the calmest reading before it', () => {
		const gyro = new GyroView([YELLOW]);
		const hand = new Hand(gyro, YELLOW);
		const desk = yaw(60);
		hand.keep(desk, 900);
		hand.move(desk, LEVEL, 450);
		hand.keep(LEVEL, 270);
		expect(drawn(gyro, YELLOW)).toBeGreaterThan(50);
		hand.turned();
		expect(drawn(gyro, YELLOW)).toBeLessThan(1);
	});

	it.each([180, 270, 360])('turned in the hand, and begun %s ms later: taken from after that', (later) => {
		const gyro = new GyroView([CORE_HOLDING]);
		const hand = new Hand(gyro);
		hand.keep(LEVEL, 900);
		hand.move(LEVEL, yaw(90), 270);
		// Not as calm as before yet.
		for (let i = 0; i < later / 90; i++) hand.read(yaw(90).multiply(turn(1, 0, 0, i % 2 ? 0 : 4)));
		hand.turned();
		// The turns were followed to their end by someone who holds the cube so.
		gyro.followed([holdingsWithTop('U').find(({quat}) => quat.angleTo(yaw(90).multiply(CORE_HOLDING.quat)) < 0.01)!], true);
		expect(hand.off(yaw(90))).toBeLessThan(5);
	});

	it('it lay on the desk with the right colour on top: straight again once it is in the hand', () => {
		const gyro = new GyroView([YELLOW]);
		const hand = new Hand(gyro, YELLOW);
		const desk = yaw(60);
		hand.keep(desk, 5000);
		expect(drawn(gyro, YELLOW)).toBeLessThan(1);
		hand.move(desk, LEVEL, 450);
		hand.keep(LEVEL, 270);
		expect(drawn(gyro, YELLOW)).toBeLessThan(1);
		// Only that once: a look at a side is a look again.
		hand.move(LEVEL, yaw(70), 270);
		hand.keep(yaw(70), 900);
		expect(Math.round(drawn(gyro, YELLOW))).toBe(70);
	});

	it('a tilt is the cube\'s own, before the first turn and after it', () => {
		const gyro = new GyroView([YELLOW]);
		const hand = new Hand(gyro, YELLOW);
		hand.keep(PITCHED, 900);
		expect(Math.round(drawn(gyro, YELLOW))).toBe(35);
		hand.turned();
		expect(Math.round(drawn(gyro, YELLOW))).toBe(35);
		hand.keep(LEVEL, 90);
		expect(drawn(gyro, YELLOW)).toBeLessThan(1);
	});

	it('a first turn that turns the core: from the reading before it', () => {
		const gyro = new GyroView([CORE_HOLDING]);
		const hand = new Hand(gyro);
		hand.keep(LEVEL, 500);
		// The core of r is on its way when the turn is reported.
		hand.read(turn(1, 0, 0, -55));
		hand.turned();
		hand.held = holdingAfter(CORE_HOLDING, ['r']);
		hand.keep(LEVEL, 200);
		expect(hand.off(LEVEL)).toBeLessThan(1);
	});

	it.each(['x', "x'", 'y', "y'", 'z', 'x y'])('an algorithm that begins with %s: turned in the hand before the first turn', (rotation) => {
		const moves = [...rotation.split(' '), 'R', 'U'];
		const gyro = new GyroView(startHoldings(YELLOW, moves));
		const hand = new Hand(gyro, YELLOW);
		hand.keep(LEVEL, 700);
		hand.held = holdingAfter(YELLOW, rotation.split(' '));
		hand.keep(yaw(12), 270);
		hand.turned();
		expect(hand.off(LEVEL, YELLOW)).toBeLessThan(13);
	});

	it('the face on top is told while the cube leans little, by a sensor that feels gravity', () => {
		for (const held of [CORE_HOLDING, holdingFor('D', 'F')]) {
			const {gyro, hand} = underWay(held);
			const top = (deg: number) => {
				hand.read(turn(1, 0, 0, deg));
				return gyro.topNow();
			};
			expect([0, 25, -25].map(top)).toEqual([held.topFace, held.topFace, held.topFace]);
			expect([35, 45, 55, -45].map(top)).toEqual([null, null, null, null]);
			// Tipped over as by an x, and not quite.
			const tipped = holdingAfter(held, ['x']).topFace;
			expect([-90, -65].map(top)).toEqual([tipped, tipped]);
		}
		const {gyro} = underWay(CORE_HOLDING, false);
		expect(gyro.topNow()).toBeNull();
	});

	describe('the colour that has to come on top', () => {
		it('is told once the cube rests on another one, and no more as soon as it is there', () => {
			const starts = [YELLOW];
			const gyro = new GyroView(starts);
			const hand = new Hand(gyro, holdingFor('R', 'U'));
			hand.keep(LEVEL, 450);
			expect(gyro.getMissingTop(starts)).toBeNull();
			hand.keep(LEVEL, 450);
			expect(gyro.getMissingTop(starts)).toBe('D');
			hand.held = holdingFor('D', 'R');
			hand.read(PITCHED);
			expect(gyro.getMissingTop(starts)).toBeNull();
			hand.keep(LEVEL, 900);
			expect(gyro.getMissingTop(starts)).toBeNull();
		});

		it('not when the algorithm begins with turning the cube to there', () => {
			const starts = startHoldings(YELLOW, ["x", "R2'"]);
			const gyro = new GyroView(starts);
			const hand = new Hand(gyro, starts[1]);
			hand.keep(LEVEL, 900);
			expect(gyro.getMissingTop(starts)).toBeNull();
			expect(gyro.getMissingTop([YELLOW])).toBe('D');
		});
	});
});

describe('a sensor that does not feel gravity', () => {
	it('the case stands still until the first turn, which gives the basis', () => {
		const gyro = new GyroView([CORE_HOLDING]);
		const hand = new Hand(gyro, CORE_HOLDING, false);
		const desk = turn(0, 1, 1, 60);
		hand.keep(desk, 900);
		hand.move(desk, LEVEL, 450);
		hand.keep(LEVEL, 270);
		expect(drawn(gyro, CORE_HOLDING)).toBe(0);
		hand.turned();
		expect(hand.off(LEVEL)).toBeLessThan(1);
		hand.read(PITCHED);
		expect(hand.off(PITCHED)).toBeLessThan(1);
	});

	it('the button in the middle of a solve: the next turn gives the basis', () => {
		const {gyro, hand} = underWay(CORE_HOLDING, false);
		gyro.reset([hand.held]);
		hand.keep(LEVEL, 300);
		hand.turned(false);
		hand.read(PITCHED);
		expect(hand.off(PITCHED)).toBeLessThan(1);
	});

	it('nothing is said about the colour on top', () => {
		const gyro = new GyroView([CORE_HOLDING]);
		const hand = new Hand(gyro, holdingFor('R', 'U'), false);
		hand.keep(LEVEL, 1200);
		expect(gyro.getMissingTop([CORE_HOLDING])).toBeNull();
	});

	it('held another way all along than shown: the cube turns with the case', () => {
		const shown = holdingFor('U', 'F');
		const found = holdingFor('U', 'R');
		const gyro = new GyroView([shown]);
		const hand = new Hand(gyro, found, false);
		hand.keep(LEVEL, 400);
		hand.turned();
		hand.read(PITCHED);
		gyro.showAs([found], shown, found);
		expect(hand.off(PITCHED)).toBeLessThan(1);
	});
});

describe('the heading the sensor lost', () => {
	it.each([24, 44, -38])('%d degrees: out as soon as the cube is calm, the tilt stays', (deg) => {
		const {gyro, hand} = underWay();
		hand.lose(deg);
		gyro.load([hand.held], true, {solved: true, followed: true});
		hand.read(LEVEL);
		expect(hand.off(LEVEL)).toBeGreaterThan(20);
		hand.keep(PITCHED, 270);
		expect(hand.off(PITCHED)).toBeLessThan(1);
	});

	it('not while the cube moves; the first turn takes the calmest reading before it', () => {
		const {gyro, hand} = underWay();
		hand.lose(40);
		gyro.load([hand.held], true, {solved: true, followed: true});
		hand.move(turn(1, 0, 0, 70), turn(1, 0, 0, 10), 270);
		expect(hand.off(turn(1, 0, 0, 10))).toBeGreaterThan(35);
		hand.move(turn(1, 0, 0, 10), turn(1, 0, 0, -8), 180);
		hand.move(turn(1, 0, 0, -8), yaw(50), 180);
		hand.turned();
		expect(hand.off(yaw(50))).toBeLessThan(6);
	});

	it.each([25, 40, 58])('a look at a side as the case comes up is no loss (%d degrees)', (deg) => {
		const {gyro, hand} = underWay();
		gyro.load([hand.held], true, {solved: true, followed: true});
		hand.keep(yaw(deg), 400);
		expect(hand.off(yaw(deg))).toBeLessThan(1);
		hand.keep(LEVEL, 300);
		hand.turned();
		expect(hand.off(LEVEL)).toBeLessThan(3);
	});

	it('nothing is taken out in the middle of a solve', () => {
		const {gyro, hand} = underWay();
		gyro.load([hand.held], true, {solved: true, followed: true});
		hand.turned();
		hand.keep(yaw(40), 500);
		expect(hand.off(yaw(40))).toBeLessThan(1);
	});

	it("a little is the hand's: the cube on the screen does not move for it", () => {
		const {gyro, hand} = underWay();
		gyro.load([hand.held], true, {solved: true, followed: true});
		hand.keep(yaw(12), 400);
		expect(hand.off(yaw(12))).toBeLessThan(1);
	});

	it('does not add up over many cases', () => {
		const {gyro, hand} = underWay();
		for (let i = 0; i < 12; i++) {
			hand.slip(i % 3 ? 10 : 35);
			gyro.load([hand.held], true, {solved: true, followed: true});
			hand.keep(LEVEL, 400);
			hand.turned();
			expect(hand.off(LEVEL)).toBeLessThan(16);
		}
	});

	it('a cube tipped on its side says nothing about its heading: left for later', () => {
		const {gyro, hand} = underWay();
		hand.lose(30);
		gyro.load([hand.held], true, {solved: true, followed: true});
		const side = turn(0, 0, 1, 85);
		hand.keep(side, 400);
		expect(Math.round(hand.off(side))).toBe(30);
		hand.keep(LEVEL, 300);
		expect(hand.off(LEVEL)).toBeLessThan(1);
	});

	it('still tipped at the first turn: hardly touched for this case', () => {
		const {gyro, hand} = underWay();
		hand.lose(30);
		gyro.load([hand.held], true, {solved: true, followed: true});
		const side = turn(1, 0, 0, 100);
		hand.keep(side, 400);
		hand.turned();
		hand.keep(LEVEL, 400);
		expect(hand.off(LEVEL)).toBeGreaterThan(25);
	});

	it('solved another way, which left the cube turned: the screen shows how it is held', () => {
		const {gyro, hand} = underWay();
		const guess = hand.held;
		hand.held = holdingAfter(guess, ['y']);
		hand.lose(-25);
		gyro.load([guess], false, {solved: true, followed: false});
		hand.keep(PITCHED, 300);
		expect(hand.off(PITCHED, guess)).toBeLessThan(1);
	});

	it('a recorded Z perm (GAN i4, fast M2s): the heading it lost is out, the tilt is the cube\'s', () => {
		const samples = decodeGyroSamples(zperm.smart_gyro).map(({t, x, y, z, w}) => ({
			at: t,
			quat: new THREE.Quaternion(x, z, -y, w).normalize(),
		}));
		// The perm (U M2 U M2 U M U2 M2 U2 M U) starts after this reading and leaves the core as it was: yellow on top.
		const before = samples.filter(({at}) => at <= 11800);
		const start = before[before.length - 1].quat;
		const held = holdingFor('D', 'B');
		const gyro = new GyroView([held]);
		before.slice(-8).forEach(({at}) => gyro.read(start, at, true));
		gyro.turned(11800, true);
		gyro.turned(11872, false, 'R');
		gyro.turned(11881, false, 'L');
		samples.filter(({at}) => at > 11800).forEach(({quat, at}) => gyro.read(quat, at, true));

		/** Around the vertical, and away from it. */
		const off = () => {
			const {x, y, z, w} = gyro.orientation(held)!;
			return {heading: Math.abs(2 * Math.atan(y / w)) / DEG, tilt: (2 * Math.asin(Math.hypot(x, z))) / DEG};
		};
		expect(off().heading).toBeGreaterThan(40);

		gyro.load([held], true, {solved: true, followed: true});
		const last = samples[samples.length - 1];
		for (let at = 13730; at < 14100; at += 90) gyro.read(last.quat, at, true);
		expect(off().heading).toBeLessThan(1);
		expect(Math.round(off().tilt)).toBe(36);
	});
});

describe('once an algorithm was followed to its end the heading is known', () => {
	const RED = holdingFor('D', 'R');
	const GREEN = holdingFor('D', 'F');
	const FRONTS = (['R', 'F', 'L', 'B'] as const).map((front) => holdingFor('D', front));
	/** The first case was followed to its end, shown and held with red in front, or held with another front. */
	const known = (held = RED, tells = true) => {
		const {gyro, hand} = underWay(RED);
		hand.held = held;
		gyro.followed([RED], tells);
		return {gyro, hand};
	};

	it('a quarter turn is always the hand\'s: the screen shows the front that is in front', () => {
		const {gyro, hand} = known();
		hand.held = GREEN;
		hand.lose(-20);
		gyro.load([RED], false, {solved: true, followed: false});
		hand.keep(PITCHED, 300);
		expect(hand.off(PITCHED, RED)).toBeLessThan(1);
		hand.turned();
		expect(hand.off(PITCHED, RED)).toBeLessThan(1);
		// The turns say so too, by then the case is drawn for it: the cube on the screen does not turn.
		gyro.showAs([GREEN], RED, GREEN);
		expect(hand.off(PITCHED)).toBeLessThan(1);
	});

	it('it could be the sensor or the hand: the first turn decides', () => {
		for (const atFirst of [52, 68]) {
			const {gyro, hand} = known();
			hand.lose(60);
			gyro.load([RED], true, {solved: true, followed: false});
			hand.keep(LEVEL, 900);
			expect(Math.round(hand.off(LEVEL))).toBe(60);
			hand.keep(yaw(atFirst - 60), 720);
			hand.turned();
			// Up to 60 the sensor lost it, further on the hand turned the cube by a quarter.
			expect(Math.round(hand.off(yaw(atFirst - 60)) / 90)).toBe(atFirst < 60 ? 0 : 1);
		}
	});

	it('the front in the hand is told, unless the cube stands between two or is tipped over', () => {
		const {gyro, hand} = known();
		expect(gyro.heldAs(FRONTS)).toBe(FRONTS[0]);
		hand.held = GREEN;
		hand.read(yaw(-20));
		expect(gyro.heldAs(FRONTS)).toBe(FRONTS[1]);
		hand.read(yaw(-45));
		expect(gyro.heldAs(FRONTS)).toBeNull();
		hand.read(turn(1, 0, 0, 80));
		expect(gyro.heldAs(FRONTS)).toBeNull();
		gyro.reset([RED]);
		hand.keep(LEVEL, 900);
		expect(gyro.heldAs(FRONTS)).toBeNull();
	});

	describe('after fast slices the sensor is lost, the turns are not', () => {
		/** So many slices, and the heading and the tilt are off by this. */
		const sliced = (count: number, heading: number, upright = true) => {
			const {gyro, hand} = underWay(RED, upright);
			gyro.followed([RED], true);
			hand.slices(count);
			hand.slip(heading);
			return {gyro, hand};
		};
		const LOST = turn(1, 0, 1, 48);

		it.each([20, 70, -100, 130])('off by %d degrees: the next case stands straight at once, and stays so', (deg) => {
			const {gyro, hand} = sliced(8, deg);
			hand.read(LOST);
			gyro.load([RED], true, {solved: true, followed: true});
			expect(drawn(gyro, RED)).toBeLessThan(1);
			// It hangs there for a second before it comes back.
			for (let i = 0; i < 12; i++) {
				hand.read(LOST);
				expect(drawn(gyro, RED)).toBeLessThan(1);
			}
			for (let tilt = 48; tilt > 0; tilt -= 6) {
				hand.read(turn(1, 0, 1, tilt));
				expect(drawn(gyro, RED)).toBeLessThan(15);
			}
			hand.keep(PITCHED, 600);
			expect(hand.off(PITCHED)).toBeLessThan(1);
			expect(gyro.isAsking()).toBe(false);
			expect(gyro.heldAs(FRONTS)).toBe(FRONTS[0]);
		});

		it('the next algorithm turns the cube in the hand meanwhile: it is shown so', () => {
			const {gyro, hand} = sliced(8, 85);
			hand.read(LOST);
			gyro.load([RED], true, {solved: true, followed: true});
			const rolled = holdingAfter(RED, ['r']);
			hand.turned();
			gyro.keep(rolled);
			expect(drawn(gyro, rolled)).toBeLessThan(1);
			// Nobody sees which colour is on top.
			expect(gyro.topNow()).toBeNull();
			hand.held = rolled;
			hand.keep(LEVEL, 900);
			expect(hand.off(LEVEL)).toBeLessThan(1);
			expect(gyro.topNow()).toBe(rolled.topFace);
		});

		it.each([70, -100])('a quarter turn once it is back is the hand\'s (%d)', (deg) => {
			const {gyro, hand} = sliced(8, deg);
			hand.read(LOST);
			gyro.load([RED], true, {solved: true, followed: true});
			hand.keep(LEVEL, 360);
			hand.held = GREEN;
			hand.keep(LEVEL, 900);
			expect(hand.off(LEVEL, RED)).toBeLessThan(1);
			expect(gyro.heldAs(FRONTS)).toBe(FRONTS[1]);
			expect(gyro.isAsking()).toBe(true);
		});

		it('one made before that is not seen, the turns of the next case bring it back', () => {
			const {gyro, hand} = sliced(8, 85);
			gyro.load([RED], true, {solved: true, followed: true});
			hand.held = GREEN;
			hand.keep(LEVEL, 900);
			expect(Math.round(hand.off(LEVEL))).toBe(90);
			hand.turned();
			gyro.showAs([GREEN], RED, GREEN);
			expect(hand.off(LEVEL)).toBeLessThan(1);
		});

		it('wrong turns that fit another front, and the case is passed: that front is not believed', () => {
			const {gyro, hand} = sliced(8, 85);
			gyro.load([RED], true, {solved: true, followed: true});
			hand.keep(LEVEL, 900);
			hand.turned();
			gyro.showAs([GREEN], RED, GREEN);
			expect(Math.round(hand.off(LEVEL))).toBe(90);
			gyro.load([RED], true, {solved: false, followed: false});
			hand.keep(LEVEL, 400);
			expect(hand.off(LEVEL)).toBeLessThan(1);
		});

		it('solved another way after a slice or two: a quarter turn stays the hand\'s', () => {
			for (const count of [2, 8]) {
				const {gyro, hand} = sliced(count, 0);
				hand.held = GREEN;
				hand.read(LEVEL);
				gyro.load([RED], true, {solved: true, followed: false});
				hand.keep(LEVEL, 900);
				expect(Math.round(hand.off(LEVEL))).toBe(count === 2 ? 0 : 90);
			}
		});

		it.each([true, false])('the next algorithm begins with a cube rotation, made at once: %s', (atOnce) => {
			for (const rotation of ["y'", 'x']) {
				const {gyro, hand} = sliced(8, 30);
				hand.read(LOST);
				gyro.load(startHoldings(RED, [rotation, 'R']), true, {solved: true, followed: true});
				if (atOnce) hand.held = holdingAfter(RED, [rotation]);
				hand.keep(LEVEL, 900);
				expect(hand.off(LEVEL)).toBeLessThan(1);
				hand.held = holdingAfter(RED, [rotation]);
				hand.keep(LEVEL, 900);
				expect(hand.off(LEVEL)).toBeLessThan(1);
			}
		});

		it('held in another way than the turns have it, the sensor is believed in the end', () => {
			const {gyro, hand} = sliced(8, 0);
			gyro.load([RED], true, {solved: true, followed: true});
			const over = turn(1, 0, 0, 90);
			hand.keep(over, 2700);
			expect(drawn(gyro, RED)).toBeLessThan(1);
			hand.keep(over, 1200);
			expect(hand.off(over)).toBeLessThan(1);
		});

		it('without gravity nothing comes back: only the heading is taken', () => {
			const {gyro, hand} = sliced(8, 85, false);
			hand.read(PITCHED);
			gyro.load([RED], true, {solved: true, followed: true, sliced: true});
			hand.keep(PITCHED, 400);
			expect(hand.off(PITCHED)).toBeLessThan(1);
		});
	});

	it('a quarter lost with wide turns is not taken for the next case', () => {
		const {gyro, hand} = known();
		const play = (alg: string, slip: number) => {
			for (const move of alg.split(' ')) {
				for (let i = 0; i < (move.includes('2') ? 2 : 1); i++) {
					hand.keep(LEVEL, 180);
					const quarter = move.replace('2', '');
					const side = /r/.test(quarter) ? 'L' : quarter[0];
					const face = 'URFDLB'.split('').find((one) => hand.held.side[one as 'U'] === side) as 'U';
					gyro.turned(hand.at + 10, false, face);
					hand.held = holdingAfter(hand.held, [quarter]);
					gyro.keep(hand.held);
					hand.slip(slip);
				}
			}
		};
		// OLL 50: eight quarters of wide turns, each loses a little.
		play("r' U r2 U' r2' U' r2 U r'", 7);
		play("R U R' U' R' F R2 U' R' U' R U R' F'", 0);
		gyro.load([hand.held], true, {solved: true, followed: true});
		hand.keep(LEVEL, 900);
		expect(hand.off(LEVEL)).toBeLessThan(10);
	});

	it('an algorithm that ends with a cube rotation: straight until the hand has made it', () => {
		const {gyro, hand} = known();
		hand.read(turn(1, 0, 0, 80));
		gyro.load([RED], true, {solved: true, followed: true});
		expect(drawn(gyro, RED)).toBeLessThan(1);
		hand.keep(LEVEL, 700);
		hand.keep(PITCHED, 200);
		expect(hand.off(PITCHED)).toBeLessThan(1);
	});

	it('the button in the middle of a case takes the heading the turns have', () => {
		const {gyro, hand} = known();
		hand.slip(90);
		hand.read(PITCHED);
		gyro.straighten(RED);
		expect(hand.off(PITCHED)).toBeLessThan(1);
		expect(gyro.heldAs(FRONTS)).not.toBeNull();
		expect(gyro.isAsking()).toBe(false);
	});

	it('how it was held as the algorithm was begun is told after it, whatever was lost on the way', () => {
		const {gyro, hand} = known();
		gyro.load([RED], true, {solved: true, followed: true});
		hand.keep(LEVEL, 400);
		hand.turned();
		hand.slip(85);
		hand.read(LEVEL);
		expect(gyro.heldAs(FRONTS)).not.toBe(FRONTS[0]);
		expect(gyro.heldAs(FRONTS, true)).toBe(FRONTS[0]);
	});

	describe('what the sensor loses after an algorithm was begun is no other front it was begun with', () => {
		it('put right by the button', () => {
			const {gyro, hand} = known();
			gyro.load([RED], true, {solved: true, followed: true});
			hand.keep(LEVEL, 400);
			hand.turned();
			hand.slip(90);
			hand.keep(LEVEL, 400);
			gyro.straighten(RED);
			hand.turned(false);
			gyro.followed([RED], true);
			expect(hand.off(LEVEL)).toBeLessThan(1);
		});

		it('put right by the turns, little by little', () => {
			const {gyro, hand} = known();
			gyro.load([RED], true, {solved: true, followed: true});
			hand.keep(LEVEL, 400);
			hand.turned();
			for (let i = 0; i < 30; i++) {
				hand.slip(3);
				hand.read(LEVEL);
				hand.turned(false);
			}
			expect(hand.off(LEVEL)).toBeLessThan(10);
			expect(gyro.heldAs(FRONTS, true)).toBe(FRONTS[0]);
			gyro.followed([RED], true);
			expect(hand.off(LEVEL)).toBeLessThan(10);
		});
	});

	it.each([true, false])('begun with another front than the heading said, only the turns can tell (%s)', (tells) => {
		const {gyro, hand} = known();
		gyro.load([RED], true, {solved: true, followed: true});
		// It was learned wrong: the cube is held as shown, and stands to the side on the screen.
		hand.slip(90);
		hand.keep(LEVEL, 400);
		hand.turned();
		expect(Math.round(hand.off(LEVEL))).toBe(90);
		// Turned in the hand on the way: that is not how it was begun.
		hand.held = GREEN;
		hand.keep(LEVEL, 400);
		hand.turned(false);
		gyro.followed([RED], tells);
		expect(Math.round(hand.off(LEVEL, RED))).toBe(tells ? 0 : 90);
	});

	describe('how to hold the cube is asked', () => {
		it('until the first turn when nothing is known, also without a gyroscope', () => {
			const gyro = new GyroView([RED]);
			gyro.load([RED], false, {solved: true, followed: false});
			expect(gyro.isAsking()).toBe(true);
			const hand = new Hand(gyro, RED);
			hand.keep(LEVEL, 900);
			expect(gyro.isAsking()).toBe(true);
			hand.turned();
			expect(gyro.isAsking()).toBe(false);
			gyro.load([RED], false, {solved: true, followed: false});
			expect(gyro.isAsking()).toBe(true);
		});

		it('not when the last case left the cube so', () => {
			const {gyro, hand} = known();
			gyro.load([RED], true, {solved: true, followed: true});
			expect(gyro.isAsking()).toBe(false);
			hand.keep(yaw(20), 400);
			expect(gyro.isAsking()).toBe(false);
		});

		it.each([true, false])('when another front is seen, until the right one is in front (left so: %s)', (left) => {
			const {gyro, hand} = known();
			hand.held = GREEN;
			gyro.load([RED], left, {solved: true, followed: true});
			expect(gyro.isAsking()).toBe(false);
			hand.keep(LEVEL, 400);
			expect(gyro.isAsking()).toBe(true);
			hand.held = RED;
			hand.keep(yaw(15), 270);
			expect(gyro.isAsking()).toBe(false);
		});

		it('again when the cube is turned away and stays so, not for a look', () => {
			const {gyro, hand} = known();
			gyro.load([RED], true, {solved: true, followed: true});
			hand.keep(LEVEL, 400);
			hand.held = GREEN;
			hand.keep(LEVEL, 450);
			expect(gyro.isAsking()).toBe(false);
			hand.keep(LEVEL, 450);
			expect(gyro.isAsking()).toBe(true);
			hand.held = RED;
			hand.keep(LEVEL, 270);
			expect(gyro.isAsking()).toBe(false);
			// Not in the middle of a solve.
			hand.turned();
			hand.held = GREEN;
			hand.keep(LEVEL, 900);
			expect(gyro.isAsking()).toBe(false);
		});

		it('the first turn tells whether another front may be held', () => {
			const {gyro, hand} = known();
			gyro.load([RED], true, {solved: true, followed: true});
			hand.keep(LEVEL, 400);
			expect(hand.turned()).toBe(false);
			gyro.load([RED], true, {solved: true, followed: true});
			hand.held = GREEN;
			hand.keep(LEVEL, 720);
			expect(hand.turned()).toBe(true);
			expect(hand.turned(false)).toBe(false);
			gyro.reset([RED]);
			hand.keep(LEVEL, 300);
			expect(hand.turned()).toBe(true);
		});

		it('not when the cube is held as chosen already', () => {
			const {gyro, hand} = known();
			gyro.load([RED], false, {solved: true, followed: false});
			hand.keep(LEVEL, 400);
			expect(gyro.isAsking()).toBe(false);
		});
	});
});

describe('the case turned out to be held another way than shown', () => {
	const shown = holdingFor('U', 'F');
	const found = holdingFor('U', 'R');

	it('turned in the hand, no gravity felt: the basis holds', () => {
		const {gyro, hand} = underWay(shown, false);
		hand.held = found;
		hand.read(PITCHED);
		gyro.showAs([found], shown, found);
		expect(hand.off(PITCHED)).toBeLessThan(1);
	});

	it('held that way all along: the cube turns with the case', () => {
		const gyro = new GyroView([shown]);
		const hand = new Hand(gyro, found);
		hand.keep(LEVEL, 400);
		hand.turned();
		hand.read(PITCHED);
		expect(hand.off(PITCHED)).toBeGreaterThan(80);
		gyro.showAs([found], shown, found);
		expect(hand.off(PITCHED)).toBeLessThan(1);
	});

	it.each([true, false])('a slice is half reported when that is found out: the start tells (found on the way: %s)', (onTheWay) => {
		const gyro = new GyroView([shown]);
		const hand = new Hand(gyro, found);
		hand.keep(LEVEL, 400);
		hand.turned();
		// The turns of M2 are in, the readings not yet.
		if (onTheWay) gyro.showAs([found], shown, holdingAfter(found, ['M2']));
		hand.keep(LEVEL, 270);
		gyro.followed([found], false);
		expect(hand.off(LEVEL)).toBeLessThan(1);
	});

	// What is on the screen: the front colour's place for the solver.
	const picture = (stance: THREE.Quaternion, held: Holding) => stance.clone().multiply(held.quat);

	it.each([true, false])('drawn with the front in the hand: only the colours change (feels gravity: %s)', (upright) => {
		const {gyro, hand} = underWay(shown, upright);
		gyro.followed([shown], true);
		hand.held = found;
		hand.keep(PITCHED, 270);
		const before = gyro.orientation(shown)!;
		gyro.showAs([found], shown, found);
		const turn = gyro.redrawn(before, shown, found)!;
		expect(picture(before.clone().multiply(turn), found).angleTo(picture(before, shown))).toBeLessThan(1e-3);
		expect(before.clone().multiply(turn).angleTo(gyro.orientation(found)!)).toBeLessThan(1e-3);
	});

	it('the heading was learned with it: the cube stays as it stands', () => {
		const gyro = new GyroView([shown]);
		const hand = new Hand(gyro, found);
		hand.keep(LEVEL, 400);
		hand.turned();
		const before = gyro.orientation(shown)!;
		gyro.showAs([found], shown, found);
		expect(gyro.redrawn(before, shown, found)).toBeNull();
		expect(before.angleTo(gyro.orientation(found)!)).toBeLessThan(1e-3);
	});

	it('no gyroscope, or the same holding: nothing to turn', () => {
		expect(new GyroView([shown]).redrawn(LEVEL, shown, found)).toBeNull();
		const {gyro} = underWay(shown);
		expect(gyro.redrawn(gyro.orientation(shown)!, shown, shown)).toBeNull();
	});

	it('before any reading: counted from the found one', () => {
		const gyro = new GyroView([shown]);
		gyro.showAs([found], shown, found);
		const hand = new Hand(gyro, found);
		hand.read(LEVEL);
		expect(hand.off(LEVEL)).toBeLessThan(1);
	});
});
