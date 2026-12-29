/**
 * Endless F2L: the cross stays solved, and the moment a pair is in its slot a new one takes its
 * place. The cube on the screen is the drill's own; the one in the hand only turns it.
 *
 * Any way to solve a pair counts, so no algorithm is followed. The case a pair is named after is how
 * it stood when the pair before it was done, where the wait for it began.
 */
import Cube from 'cubejs';
import {quarterTurnCost} from '../smart_alg_tracker';
import {countHTM} from '../../../../shared/util/solve/move_counter';
import type {F2LSlot} from '../case_rows';
import type {Holding} from '../holding';
import {inCore, seenIn, type CubeState} from './cube_ops';
import {DrillBase, NO_TIME, runs, stands} from './drill_base';
import {baseStands, dealPair, pairDone, pairNames, type PairNames} from './f2l_cases';
import type {DrillCase, DrillTarget, F2LPair, F2LPhase, F2LSettings, F2LView} from './types';

/**
 * Every pair breaks the cross on its way (R U R'), for 12 quarter turns at most in our own
 * algorithms; a few long alternatives take more. After this many, or this long without a turn, it is
 * broken. Not measured with a real cube yet.
 */
export const BROKEN_TURNS = 20;
export const BROKEN_MS = 3000;

export interface F2LDrillInput {
	/** The F2L cases of the library, and those of Advanced F2L (the full library only). */
	cases: DrillCase[];
	advanced?: DrillCase[];
	holding: Holding;
	settings: F2LSettings;
	random?: () => number;
}

export class F2LDrill extends DrillBase<F2LView, F2LSettings> {
	private readonly names: PairNames;
	private readonly random: () => number;
	chosen: Holding;
	private settings: F2LSettings;

	private status: F2LView['status'] = 'ready';
	private pairs: F2LPair[] = [];
	private broken = 0;
	/** Of this round: one chosen after its end is for the next. */
	private target: DrillTarget;

	/** The cube as the pair before left it, with the new one dealt. */
	private start: CubeState;
	/** When the wait began (null for the first pair and one tried again), and the first turn. */
	private from: number | null = null;
	private solvingFrom: number | null = null;
	private turns: string[] = [];
	private lastTurnAt = 0;
	/** Quarter turns since the cross and the closed slots stood. */
	private away = 0;
	private brokenAt = 0;

	constructor({cases, advanced = [], holding, settings, random = Math.random}: F2LDrillInput) {
		super();
		this.names = pairNames(cases, advanced);
		this.random = random;
		this.chosen = holding;
		this.settings = settings;
		this.target = settings.target;
		this.deal(new Cube(), settings.openSlots);
	}

	retry(): void {
		if (this.status === 'done') return;
		this.wait(null);
		this.changed();
	}

	finish(): void {
		this.status = 'done';
		this.changed();
	}

	restart(): void {
		this.target = this.settings.target;
		this.pairs = [];
		this.broken = 0;
		this.dealAll();
	}

	set(settings: Partial<F2LSettings>): void {
		const {openSlots} = this.settings;
		this.settings = {...this.settings, ...settings};
		if (this.status === 'done') return;
		this.target = this.settings.target;
		if (this.reached()) this.finish();
		else if (this.settings.openSlots.join() !== openSlots.join()) this.dealAll();
		else this.changed();
	}

	hold(holding: Holding): void {
		this.chosen = holding;
		if (this.status !== 'done') this.dealAll();
	}

	tick(now: number): void {
		super.tick(now);
		this.checkStill(now);
	}

	protected step(turn: string | null, at: number): void {
		if (this.status === 'done') return;
		this.checkStill(at);
		if (this.status === 'ready') this.status = 'running';
		if (this.solvingFrom === null) this.solvingFrom = at;
		if (turn) this.turns.push(turn);
		this.lastTurnAt = at;

		const {openSlots} = this.settings;
		const seen = seenIn(this.cube, this.chosen);
		if (!baseStands(seen, openSlots)) {
			this.away += turn ? quarterTurnCost(turn) : 1;
			if (this.away >= BROKEN_TURNS) this.breakAt(at);
		} else {
			this.away = 0;
			if (this.status === 'broken') this.goOn(at);
			const done = openSlots.filter((slot) => pairDone(seen, slot));
			if (done.length > 0) this.finishPairs(done, seen, at);
		}
		this.changed();
	}

	private reached(): boolean {
		return this.target !== null && this.pairs.length >= this.target;
	}

	/** Pairs that are done with one turn share the time. */
	private finishPairs(done: F2LSlot[], seen: CubeState, at: number): void {
		const before = seenIn(this.start, this.chosen);
		const share = (ms: number) => Math.round(ms / done.length);
		const solveMs = share(at - this.solvingFrom!);
		const waitMs = this.from === null ? null : share(this.solvingFrom! - this.from);
		const turns = done.length === 1 ? countHTM(this.turns) : null;
		for (const slot of done) {
			if (this.reached()) break;
			const name = this.names(before, slot);
			const pair: F2LPair = {
				index: this.pairs.length + 1,
				slot,
				case: name?.case ?? null,
				waitMs,
				solveMs,
				totalMs: (waitMs ?? 0) + solveMs,
				turns,
				caseTurns: name?.turns ?? null,
			};
			this.pairs = [...this.pairs, pair];
		}
		if (this.reached()) {
			this.status = 'done';
			return;
		}
		this.deal(seen, done);
		this.wait(at);
	}

	/** New pairs in these slots of a cube that is seen like this. */
	private deal(seen: CubeState, slots: F2LSlot[]): void {
		this.start = inCore(slots.reduce((state, slot) => dealPair(state, slot, this.random), seen), this.chosen);
		this.cube = this.start;
	}

	private dealAll(): void {
		this.deal(new Cube(), this.settings.openSlots);
		this.wait(null);
		this.changed();
	}

	/** The next pair, from its start. Its wait begins at `from`, or its time with the first turn. */
	private wait(from: number | null): void {
		this.cube = this.start;
		this.status = from === null ? 'ready' : 'running';
		this.from = from;
		this.solvingFrom = null;
		this.turns = [];
		this.away = 0;
	}

	/** Broken, and no turn for a while: whoever is on the way to a pair does not stop there. */
	private checkStill(now: number): void {
		if (this.status !== 'running' || this.away === 0 || now - this.lastTurnAt < BROKEN_MS) return;
		this.breakAt(this.lastTurnAt + BROKEN_MS);
		this.changed();
	}

	private breakAt(at: number): void {
		if (this.status === 'broken') return;
		this.status = 'broken';
		this.brokenAt = at;
		this.broken++;
	}

	/** The time it stood broken does not count. */
	private goOn(at: number): void {
		const stood = at - this.brokenAt;
		this.status = 'running';
		if (this.from !== null) this.from += stood;
		this.solvingFrom! += stood;
	}

	protected look(): F2LView {
		const {status, pairs, chosen, from, solvingFrom, settings} = this;
		const last = pairs[pairs.length - 1]?.totalMs ?? null;
		const since = (at: number) => (status === 'broken' ? stands(this.brokenAt - at) : runs(at));
		const rests = status === 'ready' || status === 'done';
		const phases: Record<F2LPhase, typeof NO_TIME> = {wait: NO_TIME, solve: NO_TIME};
		if (!rests) {
			if (from !== null) phases.wait = solvingFrom === null ? runs(from) : stands(solvingFrom - from);
			if (solvingFrom !== null) phases.solve = since(solvingFrom);
		}
		return {
			status,
			target: this.target,
			index: status === 'done' ? pairs.length : pairs.length + 1,
			clock: rests ? stands(last) : since((from ?? solvingFrom)!),
			facelets: this.cube.asString(),
			holding: chosen,
			phase: solvingFrom === null ? 'wait' : 'solve',
			phases,
			openSlots: settings.openSlots,
			broken: this.broken,
			pairs,
		};
	}
}
