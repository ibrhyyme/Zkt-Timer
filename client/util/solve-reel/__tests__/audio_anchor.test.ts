import {findTurnOnset} from '../audio_anchor';

const SR = 48000;

function track(seconds: number, clicks: number[], noise = 0.005): Float32Array {
	const a = new Float32Array(SR * seconds);
	let seed = 1;
	for (let i = 0; i < a.length; i++) {
		seed = (seed * 16807) % 2147483647;
		a[i] = ((seed / 2147483647) * 2 - 1) * noise;
	}
	for (const c of clicks) {
		const at = Math.round(c * SR);
		for (let i = 0; i < SR * 0.02; i++) a[at + i] += Math.sin(i / 3) * 0.4 * Math.exp(-i / 200);
	}
	return a;
}

describe('findTurnOnset', () => {
	it('finds a click near the expected time', () => {
		const t = findTurnOnset(track(5, [2.73, 3.0, 3.2]), SR, 2.6);
		expect(t).not.toBeNull();
		expect(Math.abs((t as number) - 2.73)).toBeLessThan(0.01);
	});

	it('gives up on silence', () => {
		expect(findTurnOnset(track(5, []), SR, 2.6)).toBeNull();
	});

	it('gives up without a second of sound before the window', () => {
		expect(findTurnOnset(track(5, [0.3]), SR, 0.2)).toBeNull();
	});
});
