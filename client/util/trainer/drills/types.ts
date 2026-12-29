/**
 * The two smart cube drills that go on without a stop: OLL to PLL (`FlowDrill`) and endless F2L
 * (`F2LDrill`). What a screen reads and what it may ask for; how it is worked out is in the engines.
 *
 * An engine is a plain object without React, a cube link or a clock of its own. Turns, the cube's
 * reports and the time come in, a new `view` comes out: `subscribe` and `view` fit
 * `useSyncExternalStore`. Every change makes a new view object, nothing in one is changed later.
 *
 * All times are milliseconds. `Date.now()` is the clock everywhere.
 */
import type {Holding} from '../holding';
import type {CheckedAlgorithm} from '../../../components/trainer/types';
import type {F2LSlot} from '../case_rows';

// ── In ──

/** A turn as the smart cube reports it (its own frame: white on top, green in front). */
export interface DrillTurn {
	turn: string;
	/** When it arrived. */
	at: number;
	/** The cube's own clock, where it has one. */
	cubeAt?: number | null;
}

/** Endless: null. */
export type DrillTarget = 10 | 25 | 50 | null;
export const DRILL_TARGETS: DrillTarget[] = [10, 25, 50, null];

export interface FlowSettings {
	target: DrillTarget;
}

export interface F2LSettings {
	target: DrillTarget;
	/** The slots to solve, as the cube on the screen is seen. Never empty. The others stay solved. */
	openSlots: F2LSlot[];
}

// ── Out ──

/** A case of the library, as the marks and "Add to set" take it. */
export type DrillCase = Pick<CheckedAlgorithm, 'category' | 'subset' | 'name' | 'algorithm'>;

/**
 * A time on the screen. `from` set: it runs, show `Date.now() - from` (LiveTime). Else it stands at
 * `ms`; both null: nothing to show yet ("-").
 */
export interface DrillClock {
	from: number | null;
	ms: number | null;
}

/**
 * - ready: the case is on the cube, the clock starts with the first turn. Also after `retry` and
 *   after the cube was gone.
 * - running
 * - broken: endless F2L only, the cross or a slot that is not to be solved is broken. The clock
 *   stands. It goes on by itself once they are back.
 * - done: the target is reached or `finish` was called, the summary is shown.
 */
export type DrillStatus = 'ready' | 'running' | 'broken' | 'done';

export interface DrillView {
	status: DrillStatus;
	target: DrillTarget;
	/** Number of the one on the cube, from 1: "12" of "12/25". When done, how many were done. */
	index: number;
	/** The big time: this solve or pair. While `ready` the last one's, null before the first. */
	clock: DrillClock;
	/** The cube to draw, 54 facelets in its own frame: white on top, green in front. */
	facelets: string;
	/** The colours that are on top and in front as it is seen. */
	holding: Holding;
}

/** The algorithm on the screen and how far it is done, as the study screen's move line takes it. */
export interface DrillMoves {
	moves: string[];
	done: number;
	/** The move in progress: a turn half done, or a wrong one. */
	tone: 'half' | 'wrong' | null;
	/** What to take back, [] for nothing (the study screen's rule: gone after more than 6). */
	fix: string[];
}

// ── OLL to PLL ──

export type FlowPhase = 'oll' | 'recognition' | 'pll';

export interface FlowView extends DrillView {
	/** The step that runs, or is next. */
	phase: FlowPhase;
	/** The three times under the big one. In `ready` all of them are empty. */
	phases: Record<FlowPhase, DrillClock>;
	/** The OLL case on the cube, or the one just done. */
	oll: DrillCase;
	/** The PLL that was left. Null before the OLL is done, and when there is none (skipped). */
	pll: DrillCase | null;
	/** The name of the current step's case may be shown: from its first turn on (U turns do not count for PLL). */
	named: boolean;
	/** For "show moves". In `recognition` with the U turn that comes first. */
	line: DrillMoves;
	/** The oldest first. */
	solves: FlowSolve[];
}

export interface FlowSolve {
	index: number;
	oll: DrillCase;
	ollMs: number;
	/** Null: the PLL was skipped. */
	pll: {case: DrillCase; recognitionMs: number; solveMs: number} | null;
	totalMs: number;
	/** No wrong turn taken back in it. Another algorithm is no mistake. */
	clean: boolean;
}

export interface FlowSummary {
	count: number;
	clean: number;
	/** The slowest solve. */
	worstMs: number | null;
	/** PLL rows without the skipped ones. */
	oll: MeanAndBest;
	recognition: MeanAndBest;
	pll: MeanAndBest;
	total: MeanAndBest;
	/** Up to three each, the slowest first. A case that came more than once: its mean. */
	slowestOll: {case: DrillCase; ms: number}[];
	slowestPll: {case: DrillCase; recognitionMs: number; solveMs: number; ms: number}[];
}

// ── Endless F2L ──

export type F2LPhase = 'wait' | 'solve';

export interface F2LView extends DrillView {
	phase: F2LPhase;
	/** The first pair, and one tried again, has no wait: that clock stays empty. */
	phases: Record<F2LPhase, DrillClock>;
	openSlots: F2LSlot[];
	/** How many times the cross (or a closed slot) broke in this session. */
	broken: number;
	/** The oldest first. */
	pairs: F2LPair[];
}

export interface F2LPair {
	index: number;
	slot: F2LSlot;
	/** Null: its pieces were where no case of ours has them, only the slot can be written. */
	case: DrillCase | null;
	/** Null for the first pair and one tried again. */
	waitMs: number | null;
	solveMs: number;
	totalMs: number;
	/** Turns made for it, a half turn is one. Null when it shared them with another pair. */
	turns: number | null;
	/** The same count of the case's algorithm, with the turn of the top layer it needs first. */
	caseTurns: number | null;
}

export interface F2LSummary {
	count: number;
	broken: number;
	worstMs: number | null;
	wait: MeanAndBest;
	solve: MeanAndBest;
	total: MeanAndBest;
	/** Up to three cases with a name, the slowest first. A case that came more than once: its mean, and the turns of its slowest. */
	slowest: {case: DrillCase; ms: number; turns: number | null; caseTurns: number | null}[];
}

export interface MeanAndBest {
	mean: number | null;
	best: number | null;
}

// ── What a screen may ask for ──

export interface Drill<View, Settings> {
	readonly view: View;
	/** Returns the unsubscribe. */
	subscribe(listener: () => void): () => void;

	/** "Try again": this case or pair from its start, the clock waits for the first turn. */
	retry(): void;
	/** "Finish": to the summary, what is not finished does not count. */
	finish(): void;
	/** "Start over" and "Reset session": no solves, number 1, a new case. */
	restart(): void;
	/** Takes effect at once. Other open slots deal a new cube; the finished pairs stay. */
	set(settings: Partial<Settings>): void;
}

/** What the turns tell about the cube in the hand, for the gyroscope. */
export interface HeldTold {
	/** How it was held as these moves began, and how it is now. */
	holding: Holding;
	moves: string[];
	now: Holding;
	/** It was drawn in another holding until this turn. */
	changed: boolean;
	/** The moves were made to their end. */
	followed: boolean;
}

/** Between an engine and the cube on the screen (DrillCube). Not for the screens. */
export interface DrillInput {
	/** The holding chosen in the settings. */
	readonly chosen: Holding;
	/** From the last call of `turn`, `report` or `tick`, null when it told nothing. */
	readonly told: HeldTold | null;

	turn(turn: DrillTurn): void;
	/** The cube's report of its whole state (54 facelets): puts a lost turn right. */
	report(facelets: string, at: number): void;
	/** The report had these turns already, which arrive only now. */
	takeBack(turns: string[]): void;
	/** A few times a second while `running`: finds a lost turn, and in F2L a cross left broken. */
	tick(now: number): void;
	/** The cube is gone, or the app is: this one starts over, with the same number. */
	interrupt(): void;
	/** Held with another top or front from now on (settings). */
	hold(holding: Holding): void;
	/** The gyroscope sees the cube held like this: a case any front will do for is drawn so, unless it was begun. */
	see(holding: Holding): void;
}
