import * as THREE from 'three';
import {AGREE_DEG, GyroHome, MOVES} from '../gyro_home';

const DEG = Math.PI / 180;
const turn = (x: number, y: number, z: number, deg: number) =>
	new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z).normalize(), deg * DEG);
const LEVEL = new THREE.Quaternion();
const heading = (deg: number) => turn(0, 1, 0, deg);
const apart = (a: THREE.Quaternion, b: THREE.Quaternion) => a.angleTo(b) / DEG;

/** A hand with a cube: `world` is how the sensor's world lies, the cube is read every 90 ms. */
function hand(world: THREE.Quaternion, upright = false) {
	const home = new GyroHome();
	let at = 1000;
	let shown = LEVEL;
	const hold = (held: THREE.Quaternion, ms = 720) => {
		for (let t = 0; t < ms; t += 90) shown = home.read(world.clone().multiply(held), (at += 90), upright);
	};
	return {
		home,
		hold,
		/** The moves `from` to `to` of the scramble, the cube held so. True when the drawn cube was put right. */
		scramble(held: (move: number) => THREE.Quaternion, from: number, to: number) {
			let moved = false;
			for (let move = from; move <= to; move++) {
				hold(held(move));
				const stance = home.scrambled(move, at);
				if (stance) [shown, moved] = [stance, true];
			}
			return moved;
		},
		off: (held: THREE.Quaternion) => apart(shown, held),
	};
}

const still = (held: THREE.Quaternion) => () => held;
const lean = turn(1, 0, 0, 12);

describe('gyro home', () => {
	it('counts from the first reading until the scramble says more', () => {
		const h = hand(turn(1, 2, 3, 70));
		h.hold(LEVEL);
		expect(h.off(LEVEL)).toBeLessThan(0.1);
		h.hold(turn(1, 0, 0, 90));
		expect(h.off(turn(1, 0, 0, 90))).toBeLessThan(0.1);
	});

	it.each([
		['with yellow on top', turn(1, 0, 0, 180)],
		['with another side in front', heading(90)],
		['leaning to the side', turn(1, 0, 1, 50)],
	])('puts the cube right that was linked %s', (_, first) => {
		const h = hand(turn(1, 2, 3, 70));
		h.hold(first);
		expect(h.scramble(still(LEVEL), 1, MOVES - 1)).toBe(false);
		expect(h.off(LEVEL)).toBeGreaterThan(40);
		expect(h.scramble(still(LEVEL), MOVES, MOVES)).toBe(true);
		expect(h.off(LEVEL)).toBeLessThan(0.1);
	});

	it('is done once per scramble and again in the next one', () => {
		const h = hand(LEVEL);
		h.hold(heading(90));
		expect(h.scramble(still(LEVEL), 1, MOVES + 1)).toBe(true);
		expect(h.scramble(still(heading(40)), MOVES + 2, 18)).toBe(false);
		h.home.scrambled(0, 0);
		expect(h.scramble(still(heading(40)), 1, MOVES + 1)).toBe(true);
		expect(h.off(LEVEL)).toBeLessThan(0.1);
	});

	it('is done again in the same scramble when the link was lost in it', () => {
		const h = hand(LEVEL);
		h.hold(heading(90));
		expect(h.scramble(still(LEVEL), 1, 8)).toBe(true);
		h.home.linked();
		h.hold(heading(150));
		expect(h.off(LEVEL)).toBeGreaterThan(140);
		expect(h.scramble(still(heading(150)), 9, 8 + MOVES - 1)).toBe(false);
		expect(h.scramble(still(heading(150)), 8 + MOVES, 8 + MOVES)).toBe(true);
		expect(h.off(LEVEL)).toBeLessThan(0.1);
	});

	it('leaves the cube alone for what is the hand', () => {
		const h = hand(LEVEL);
		h.hold(LEVEL);
		expect(h.scramble(still(heading(12)), 1, 19)).toBe(false);
	});

	it('does nothing while the moves do not agree', () => {
		const h = hand(LEVEL);
		h.hold(heading(90));
		expect(h.scramble((move) => heading((move % 2 ? 1 : -1) * (AGREE_DEG + 5)), 1, 19)).toBe(false);
		h.home.scrambled(0, 0);
		// One look to the side in the middle: only the moves after it count.
		const look = MOVES - 1;
		expect(h.scramble((move) => (move === look ? turn(1, 0, 0, 80) : LEVEL), 1, look + MOVES - 1)).toBe(false);
		expect(h.scramble(still(LEVEL), look + MOVES, look + MOVES)).toBe(true);
	});

	it('takes the mean when the moves are nearly alike', () => {
		const h = hand(LEVEL);
		h.hold(heading(90));
		const swing = (move: number) => heading((move % 2 ? 1 : -1) * (AGREE_DEG - 10));
		expect(h.scramble(swing, 1, MOVES)).toBe(true);
		expect(h.off(swing(MOVES))).toBeLessThan(AGREE_DEG / MOVES);
	});

	it('begins anew when a move is taken back, and does not count the same one twice', () => {
		const h = hand(LEVEL);
		h.hold(heading(90));
		const back = MOVES - 2;
		h.scramble(still(LEVEL), 1, MOVES - 1);
		expect(h.scramble(still(LEVEL), back, back)).toBe(false);
		expect(h.scramble(still(LEVEL), back, back)).toBe(false);
		expect(h.scramble(still(LEVEL), back + 1, back + MOVES - 1)).toBe(false);
		expect(h.scramble(still(LEVEL), back + MOVES, back + MOVES)).toBe(true);
	});

	it('does not count moves that came with one reading', () => {
		const h = hand(LEVEL);
		h.hold(heading(90));
		h.hold(LEVEL);
		for (let move = 1; move <= 12; move++) expect(h.home.scrambled(move, 2500)).toBeNull();
	});

	it('keeps the holding the member pressed the button in, and takes only the drift out', () => {
		const h = hand(LEVEL);
		h.hold(LEVEL);
		h.home.press();
		h.hold(LEVEL);
		expect(h.scramble(still(turn(1, 0, 0, 180)), 1, 19)).toBe(false);
		h.home.scrambled(0, 0);
		expect(h.scramble(still(heading(40)), 1, MOVES)).toBe(true);
		h.home.linked();
		h.home.scrambled(0, 0);
		expect(h.scramble(still(heading(130)), 1, MOVES)).toBe(true);
	});

	it('draws white on top and green in front when the button is pressed', () => {
		const h = hand(turn(1, 2, 3, 70));
		expect(apart(h.home.press(), LEVEL)).toBeLessThan(0.1);
		h.hold(LEVEL);
		h.hold(turn(1, 0, 1, 130));
		expect(apart(h.home.press(), LEVEL)).toBeLessThan(0.1);
	});

	describe('a sensor that feels gravity', () => {
		it('shows the colour on top from the first reading', () => {
			for (const held of [turn(1, 0, 0, 180), turn(1, 0, 0, 90), turn(0, 0, 1, 90), lean]) {
				const h = hand(heading(70), true);
				h.hold(held);
				const up = (q: THREE.Quaternion) => new THREE.Vector3(0, 1, 0).applyQuaternion(q.clone().conjugate());
				const shown = h.home.read(heading(70).multiply(held), 9000, true);
				expect(up(shown).angleTo(up(held)) / DEG).toBeLessThan(0.1);
			}
		});

		it('keeps the tilt of the hand and puts the front right', () => {
			const h = hand(heading(70), true);
			h.hold(heading(-90).multiply(lean));
			expect(h.scramble(still(lean), 1, MOVES)).toBe(true);
			expect(h.off(lean)).toBeLessThan(0.1);
		});

		const yellowTop = turn(0, 0, 1, 180);

		it.each([
			['white on top', lean, lean],
			['yellow on top', yellowTop, yellowTop],
			['yellow on top and blue in front', turn(1, 0, 0, 180), yellowTop],
			['red on top', turn(0, 0, 1, 90), turn(0, 0, 1, 90)],
			['green on top', turn(1, 0, 0, -90), turn(1, 0, 0, -90)],
		])('keeps the tilt when the button is pressed with %s, and turns green to the front', (_, held, drawn) => {
			const h = hand(heading(70), true);
			h.hold(LEVEL);
			h.hold(heading(-60).multiply(held));
			const pressed = h.home.press();
			expect(apart(pressed, drawn)).toBeLessThan(0.1);
			// Twice before the cube says anything: nothing changes.
			expect(apart(h.home.press(), pressed)).toBeLessThan(0.1);
			// The next reading draws the same, so the cube does not swing.
			h.hold(heading(-60).multiply(held), 90);
			expect(h.off(pressed)).toBeLessThan(0.1);
		});

		it('does not swing after the button when the hand trembles with yellow on top', () => {
			const h = hand(heading(70), true);
			h.hold(yellowTop);
			const pressed = h.home.press();
			for (const [x, z] of [[1, 0], [0, 1], [-1, 1], [1, 1]]) {
				h.hold(turn(x, 0, z, 3).multiply(yellowTop), 90);
				expect(h.off(pressed)).toBeLessThan(3.1);
			}
		});

		it('still takes the front from the scramble when the button was pressed without white on top', () => {
			const h = hand(heading(70), true);
			h.hold(yellowTop);
			h.home.press();
			expect(h.scramble(still(heading(100)), 1, MOVES)).toBe(true);
			expect(h.off(LEVEL)).toBeLessThan(0.1);
			// Pressed with white on top, the member's word stands.
			h.home.press();
			h.home.scrambled(0, 0);
			expect(h.scramble(still(heading(200)), 1, 19)).toBe(false);
		});

		it('takes the front from the scramble when the button is pressed after that scramble had aligned', () => {
			const h = hand(heading(70), true);
			h.hold(LEVEL);
			h.scramble(still(LEVEL), 1, MOVES);
			h.hold(heading(100).multiply(yellowTop));
			h.home.press();
			expect(h.scramble(still(LEVEL), MOVES + 1, 2 * MOVES)).toBe(true);
			expect(h.off(LEVEL)).toBeLessThan(0.1);
		});

		it('has green in front when linked with yellow on top, however the hand trembles', () => {
			for (const [x, z] of [[1, 0], [0, 1], [-1, 0], [0, -1], [-1, 1], [1, 1]]) {
				const h = hand(heading(70), true);
				h.hold(turn(x, 0, z, 3).multiply(yellowTop), 90);
				expect(h.off(yellowTop)).toBeLessThan(3.1);
			}
		});

		it('begins anew when this cube is linked after one that does not feel gravity', () => {
			const {home} = hand(LEVEL);
			// The other cube's first reading is its own world, tipped any way.
			home.read(turn(1, 2, 3, 100), 1000);
			home.linked();
			expect(apart(home.read(heading(70).multiply(lean), 5000, true), lean)).toBeLessThan(1);
			// And back: its first reading is white on top and green in front again.
			home.linked();
			expect(apart(home.read(turn(1, 2, 3, 100), 9000), LEVEL)).toBeLessThan(0.1);
		});

		it('takes no front from a scramble that is made with another colour on top', () => {
			const h = hand(heading(70), true);
			h.hold(LEVEL);
			expect(h.scramble(still(turn(1, 0, 0, 180)), 1, 19)).toBe(false);
			expect(h.scramble(still(turn(0, 0, 1, 90)), 1, 19)).toBe(false);
		});
	});
});
