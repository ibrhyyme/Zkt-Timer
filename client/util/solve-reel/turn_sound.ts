/**
 * The cube video's turn sound (product decision): a soft click where each layer comes home,
 * made here, no recording. Quiet, and no two alike, so a fast algorithm reads as turning and not
 * as a machine gun. The camera video has the cube's own sound and never gets these.
 */

/** Turns closer than this are one movement of the hand (a slice, a half turn) and click once. */
const MIN_GAP_SEC = 0.055;
/** Under this gap to the one before, a click is softened: the ear adds close clicks up. */
const CLOSE_GAP_SEC = 0.14;
/** Loudest sample of a click, about -21 dBFS: well under the closing sound's -3. */
const CLICK_PEAK = 0.09;
const CLICK_SEC = 0.035;

/** When the clicks fall, in seconds, from the turns' own times (rising). */
export function clickTimes(turnSecs: number[]): number[] {
	const out: number[] = [];
	for (const t of turnSecs) if (!out.length || t - out[out.length - 1] >= MIN_GAP_SEC) out.push(t);
	return out;
}

/** A repeatable 0..1 for click `n`: the same solve always sounds the same. */
function dice(n: number, salt: number): number {
	const x = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453;
	return x - Math.floor(x);
}

/** One click: the snap of the layer (a breath of noise) over the plastic's short knock. */
function click(n: number, rate: number, gain: number): Float32Array {
	const out = new Float32Array(Math.round(CLICK_SEC * rate));
	const pitch = 0.86 + dice(n, 1) * 0.28;
	const low = 2 * Math.PI * 1150 * pitch;
	const high = 2 * Math.PI * 2700 * (0.9 + dice(n, 2) * 0.2);
	const snap = 0.5 + dice(n, 3) * 0.3;
	let smooth = 0;
	let peak = 0;
	for (let i = 0; i < out.length; i++) {
		const t = i / rate;
		// Low-passed, so it is a soft tick and not a hiss.
		smooth += (dice(i, n + 7) * 2 - 1 - smooth) * 0.35;
		const v = Math.sin(low * t) * Math.exp(-t / 0.0065) + 0.45 * Math.sin(high * t) * Math.exp(-t / 0.003) + snap * smooth * Math.exp(-t / 0.002);
		// A one millisecond rise: starting at full height is a pop of its own.
		out[i] = v * Math.min(1, t / 0.001);
		peak = Math.max(peak, Math.abs(out[i]));
	}
	for (let i = 0; i < out.length; i++) out[i] *= (CLICK_PEAK * gain) / peak;
	return out;
}

/** Adds the clicks to the sound's channels, `times` in seconds of the output. */
export function addClicks(planes: Float32Array[], times: number[], rate: number): void {
	times.forEach((sec, n) => {
		const gap = n ? sec - times[n - 1] : Infinity;
		const close = Math.min(1, Math.max(0.55, gap / CLOSE_GAP_SEC));
		const sound = click(n, rate, close * (0.75 + dice(n, 4) * 0.25));
		const from = Math.round(sec * rate);
		for (const plane of planes) {
			for (let i = 0; i < sound.length && from + i < plane.length; i++) if (from + i >= 0) plane[from + i] += sound[i];
		}
	});
}
