import type { BrainSnap } from './decision';

/** Heights are shares of the picture as it is shown, from its top. */
export const PLACEMENT = {
	/** The lower edge of the frame drawn on the picture: the wrists belong above it. */
	line: 0.8,
	okAbove: 0.82,
	backBelow: 0.85,
	// The hands rest this long before the wrists count, by the median of the results meanwhile.
	windowMs: 800,
	minLooks: 5,
	// Shares of a solve's results with both hands in them. The first moment of a solve is left out.
	good: 0.9,
	bad: 0.7,
	skipMs: 300,
	minSolveMs: 3000,
};

/**
 * Should the phone stand otherwise? Says when the frame for the wrists is on the picture: from a
 * new picture on, until the wrists rest above its lower edge or a solve went with both hands in
 * sight. Only ever a hint: the timer never waits for it.
 */
export class Placement {
	shown = true;
	private proven = false;
	private looks: { t: number; low: number }[] = [];
	private from: number | null = null;
	private last = 0;
	private results = 0;
	private both = 0;

	/** Once per result of the brain; `turned`: the picture is shown upside down from how it came. */
	push(r: { t: number; hands: number[][]; snap: BrainSnap }, turned: boolean): void {
		if (r.snap.state !== 'ready') this.looks = [];
		else if (r.hands.length === 2) this.look(r.t, Math.max(...r.hands.map((h) => (turned ? 1 - h[1] : h[1]))));
		if (r.snap.state !== 'solving') return;
		if (this.from !== r.snap.startT) {
			this.from = r.snap.startT;
			this.results = this.both = 0;
		}
		this.last = r.t;
		if (r.t <= this.from! + PLACEMENT.skipMs) return;
		this.results++;
		if (r.hands.length === 2) this.both++;
	}

	/** `low`: the lower wrist of the two. */
	private look(t: number, low: number): void {
		this.looks.push({ t, low });
		const rested = t - this.looks[0].t >= PLACEMENT.windowMs;
		this.looks = this.looks.filter((l) => l.t >= t - PLACEMENT.windowMs);
		if (!rested || this.looks.length < PLACEMENT.minLooks) return;
		const sorted = this.looks.map((l) => l.low).sort((a, b) => a - b);
		const median = sorted[sorted.length >> 1];
		if (median <= PLACEMENT.okAbove) this.shown = false;
		else if (median > PLACEMENT.backBelow && !this.proven) this.shown = true;
	}

	/** The solve is over, however it ended. `counts`: both hands were needed for it. */
	solveEnded(counts: boolean): void {
		const share = counts && this.from !== null && this.results && this.last - this.from >= PLACEMENT.minSolveMs ? this.both / this.results : null;
		this.from = null;
		if (share === null) return;
		if (share >= PLACEMENT.good) {
			this.shown = false;
			this.proven = true;
		} else if (share < PLACEMENT.bad) {
			this.shown = true;
			this.proven = false;
		}
	}
}
