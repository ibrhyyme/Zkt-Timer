/**
 * Finds the first turn's click in the recording's sound, near where the clock says it is.
 * Returns the click's time in seconds, or null when no clear onset is found.
 */
export function findTurnOnset(samples: Float32Array, sampleRate: number, expectedSec: number, windowSec = 0.4): number | null {
	const hop = Math.max(1, Math.round(sampleRate * 0.005));
	const envAt = (sec: number) => {
		const from = Math.max(0, Math.round(sec * sampleRate));
		const to = Math.min(samples.length, from + hop);
		let peak = 0;
		for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(samples[i]));
		return peak;
	};

	// Noise floor: the quietest half of the second before the window.
	const before: number[] = [];
	for (let t = expectedSec - windowSec - 1; t < expectedSec - windowSec; t += hop / sampleRate) {
		if (t >= 0) before.push(envAt(t));
	}
	if (!before.length) return null;
	before.sort((a, b) => a - b);
	const noise = before[Math.floor(before.length / 2)];

	const from = Math.max(0, expectedSec - windowSec);
	const to = expectedSec + windowSec;
	let max = 0;
	for (let t = from; t < to; t += hop / sampleRate) max = Math.max(max, envAt(t));
	if (max < noise * 3 || max < 0.02) return null;

	const threshold = noise + (max - noise) * 0.4;
	for (let t = from; t < to; t += hop / sampleRate) {
		if (envAt(t) >= threshold) return t;
	}
	return null;
}
