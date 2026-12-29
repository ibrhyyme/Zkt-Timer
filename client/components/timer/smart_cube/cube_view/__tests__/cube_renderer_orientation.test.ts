import * as THREE from 'three';

import { CubeRenderer } from '../render/cube_renderer';

const DEG = Math.PI / 180;
const turned = (deg: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), deg * DEG);

/** The renderer without its canvas: what it eases to, what it drew at once, and how often it asked for a frame. */
function standing() {
	const cube = Object.create(CubeRenderer.prototype);
	const root = new THREE.Quaternion();
	let now = 10000;
	let frames = 0;
	Object.assign(cube, { target: new THREE.Quaternion(), movedAt: 0, stage: { cubeRoot: { quaternion: root } } });
	cube.wake = () => frames++;
	jest.spyOn(performance, 'now').mockImplementation(() => now);
	return {
		read(deg: number, ms = 50) {
			now += ms;
			cube.setOrientation(turned(deg));
			return this.behind(deg);
		},
		put: (deg: number) => cube.setOrientation(turned(deg), true),
		turnFrame: (deg: number) => cube.turnFrame(turned(deg)),
		/** Degrees between the hand and where the drawn cube goes. */
		behind: (deg: number) => cube.target.angleTo(turned(deg)) / DEG,
		drawnAt: (deg: number) => root.angleTo(turned(deg)) / DEG,
		frames: () => frames,
	};
}

describe('the orientation of the drawn cube', () => {
	afterEach(() => jest.restoreAllMocks());

	it('asks for no frame while the cube lies and its sensor trembles', () => {
		const cube = standing();
		for (let i = 0; i < 2000; i++) cube.read(0.15 * Math.sin(i * 1.7) + 0.0001 * i);
		expect(cube.frames()).toBe(0);
	});

	it('is a tenth of a degree behind a slow turn at most, once it moves', () => {
		for (const perSecond of [1, 2, 10]) {
			const cube = standing();
			let most = 0;
			for (let i = 1; i <= 200; i++) {
				const behind = cube.read((perSecond * i) / 20);
				if (cube.frames() > 0) most = Math.max(most, behind);
				else expect(behind).toBeLessThanOrEqual(0.5);
			}
			expect(most).toBeLessThanOrEqual(0.1001);
		}
	});

	it('adds up a creep too slow to be seen, instead of losing it', () => {
		const cube = standing();
		for (let i = 1; i <= 4000; i++) expect(cube.read(0.001 * i)).toBeLessThanOrEqual(0.5001);
		expect(cube.frames()).toBeLessThan(10);
	});

	it('takes the smallest step from a caller with its own clock, and from another way to hold it', () => {
		const cube = standing();
		cube.put(0.01);
		expect(cube.behind(0.01)).toBeCloseTo(0, 5);
		expect(cube.drawnAt(0.01)).toBeCloseTo(0, 5);
		cube.turnFrame(0.01);
		expect(cube.behind(0.02)).toBeCloseTo(0, 5);
		expect(cube.frames()).toBe(2);
	});
});
