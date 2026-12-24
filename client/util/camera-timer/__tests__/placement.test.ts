import type { BrainSnap } from '../decision';
import { Placement, PLACEMENT } from '../placement';

const STEP = 16;
/** Two hands whose lower wrist is at `wrist` in the picture as it comes; `hands`: how many are seen. */
const seen = (wrist: number, hands: number) => [wrist - 0.05, wrist].slice(0, hands).map((y) => [0.5, y, 0]);
const snap = (state: BrainSnap['state'], startT: number | null = null) => ({ state, startT }) as BrainSnap;

/** `ms` of results, 16 ms apart, from `from` on; returns when the next one is due. */
function feed(p: Placement, from: number, ms: number, state: BrainSnap['state'], wrist: number, hands = 2, turned = false, startT: number | null = null) {
	let t = from;
	for (; t < from + ms; t += STEP) p.push({ t, hands: seen(wrist, hands), snap: snap(state, startT) }, turned);
	return t;
}
const rest = (p: Placement, wrist: number, from = 0, ms = 1000, turned = false) => feed(p, from, ms, 'ready', wrist, 2, turned);
/** A solve in which both hands are seen in `share` of the results. */
function solve(p: Placement, share: number, ms = 6000, counts = true) {
	const startT = 5000;
	const many = Math.round(ms * share);
	feed(p, feed(p, startT + PLACEMENT.skipMs, many, 'solving', 0.9, 2, false, startT), ms - many, 'solving', 0.9, 1, false, startT);
	p.solveEnded(counts);
}

it('is there for a new picture, and goes once the wrists rest above the line', () => {
	const p = new Placement();
	expect(p.shown).toBe(true);
	rest(p, 0.95);
	expect(p.shown).toBe(true);
	rest(p, 0.75, 2000);
	expect(p.shown).toBe(false);
});

it('takes a rest, not a moment', () => {
	const p = new Placement();
	rest(p, 0.75, 0, PLACEMENT.windowMs - 100);
	expect(p.shown).toBe(true);
	// The hands left in between.
	feed(p, 700, 50, 'idle', 0.75);
	rest(p, 0.75, 800, PLACEMENT.windowMs - 100);
	expect(p.shown).toBe(true);
	// One result far off the others.
	const q = new Placement();
	const t = rest(q, 0.95);
	q.push({ t, hands: seen(0.7, 2), snap: snap('ready') }, false);
	expect(q.shown).toBe(true);
});

it('comes back only when the wrists are clearly below it', () => {
	const p = new Placement();
	rest(p, 0.78);
	rest(p, (PLACEMENT.okAbove + PLACEMENT.backBelow) / 2, 2000);
	expect(p.shown).toBe(false);
	rest(p, 0.88, 4000);
	expect(p.shown).toBe(true);
});

it('measures the picture as it is shown when it comes upside down', () => {
	const p = new Placement();
	// Wrists at the upper edge of what the phone sends: the lower edge on the page.
	rest(p, 0.1, 0, 1000, true);
	expect(p.shown).toBe(true);
	rest(p, 0.35, 2000, 1000, true);
	expect(p.shown).toBe(false);
});

it('trusts a solve with both hands in sight more than the line', () => {
	const p = new Placement();
	solve(p, 1);
	expect(p.shown).toBe(false);
	rest(p, 0.95, 20000);
	expect(p.shown).toBe(false);
});

it('comes back after a solve that lost a hand, and says nothing about one in between', () => {
	const p = new Placement();
	rest(p, 0.75);
	solve(p, 0.8);
	expect(p.shown).toBe(false);
	solve(p, 0.5);
	expect(p.shown).toBe(true);
	solve(p, 0.8);
	expect(p.shown).toBe(true);
});

it('leaves out short solves, solves with one hand, and ends without a solve', () => {
	const p = new Placement();
	rest(p, 0.75);
	solve(p, 0, PLACEMENT.minSolveMs - 500);
	solve(p, 0, 6000, false);
	p.solveEnded(true);
	expect(p.shown).toBe(false);
});
