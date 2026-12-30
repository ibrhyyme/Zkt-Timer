/**
 * Follows an algorithm on a smart cube whose front colour is not known.
 *
 * The case on the screen stands with one colour in front, the member may hold the cube with
 * another. Every way the cube can be held gets a tracker of its own (SmartAlgTracker), which reads
 * the same turns and state reports as that holding sees them. One of them is the one shown:
 *
 *  - It stays as long as it follows, also when another follows too (U turns, M2).
 *  - When it falls off and another holding is on the algorithm, nothing is decided yet: a wrong
 *    first turn looks just like a right one with another front. The turn is shown as pending, or
 *    as the error it most likely is once a case was completed with the shown holding (doubtFront:
 *    the gyroscope sees another front, or any will do and none is seen).
 *  - One more algorithm move on that other holding decides: it is the one shown from then on, with
 *    its own mistakes. Those the old one counted were turns it misread.
 *
 * The case can also be solved with another algorithm than the drilled one. The turns of the attempt
 * are put on the case itself (the cube in the hand was never set up on it), and once no holding is
 * on the algorithm any more, the attempt ends when the case's step is done there (case_step.ts).
 * While one still is, only the algorithm's own end counts: the step can be done a U turn earlier.
 *
 * With one holding and no step this is SmartAlgTracker as it is. Turns and states come in as the
 * cube reports them (its own frame); nothing outside has to turn them.
 *
 * An algorithm can leave the cube turned in the hand (a cube rotation, a wide or slice turn). The
 * next case goes on from there: nextHoldings puts that holding first (holdingsForCase). A member who
 * held the cube with another front than shown, where the front matters, gets the next case in the
 * chosen holding again.
 */
import {isLLCategory} from './algorithm_engine';
import {
	CORE_HOLDING,
	heldTurn,
	holdingAfter,
	holdingsForCase,
	holdingsWithTop,
	reholdFacelets,
	renamedTurn,
	sameHolding,
	sliceIn,
	sliceOf,
	type Holding,
} from './holding';
import {MANY_SLICES} from './gyro_view';
import {SmartAlgTracker, type CubeStateOps, type SmartMoveResult, type SmartMoveVerdict} from './smart_alg_tracker';
import type {CubeFace} from '../../components/trainer/types';

export interface FrontFinderOps<S> extends CubeStateOps<S> {
	/** `state` with the turns on it that take a cube from `start` to `end`. */
	carry(state: S, start: S, end: S): S;
	/** 54 facelets as a state, null for a report no cube can have. */
	read(facelets: string): S | null;
	write(state: S): string;
}

/** The case as a state, centres home, and when its step is done (54 facelets). */
export interface CaseToSolve<S> {
	state: S;
	done: (facelets: string) => boolean;
}

export interface FrontFinderResult extends Omit<SmartMoveResult, 'verdict'> {
	/** masked: the moves are hidden, nothing is judged. */
	verdict: SmartMoveVerdict | 'masked';
	/** The turn is right with another front than shown: the next one tells whether it was. */
	undecided: boolean;
	/** Another holding is shown from this turn on. */
	frontChanged: boolean;
	/** The attempt began so many U turns earlier: the last ones that moved its start (moveStart). */
	givenBack: number;
}

interface Candidate<S> {
	holding: Holding;
	tracker: SmartAlgTracker<S>;
	last: SmartMoveResult | null;
	/** Wrong turns that were taken back: the algorithm was picked up again after them. */
	mistakes: number;
	/** Wrong turns since the algorithm was left. Another algorithm, if it never comes back to it. */
	open: number;
	/** A part of the algorithm was passed another way: it was left and met again further on. */
	bypassed: boolean;
	/**
	 * The state the attempt starts from. Further ones when turns came before it that were taken for
	 * the end of the last solution (moveStart): the states before those, should they be part of it.
	 */
	starts: S[];
}

export class FrontFinder<S> {
	private candidates: Candidate<S>[] = [];
	private shown = 0;
	private algMoves: string[] = [];
	private target: CaseToSolve<S> | null = null;
	private done = false;
	/** The last attempt ended on the case's step, not on the algorithm's end. */
	private byStep = false;
	/** The case before this one was solved another way. */
	private afterOtherWay = false;
	/** The holding a case was completed with, when no other one fitted that case. */
	private confirmed: Holding | null = null;
	/** The front the gyroscope saw as the attempt began, where it is not the shown one. */
	private seen: Holding | null = null;
	/** How the cube may have been held when this case came up (heldAfter). */
	private held: Holding[] = [];
	/** The last holding with the chosen top, for a last layer case after the top was turned away. */
	private found: Holding | null = null;
	/** The holding chosen in the settings. */
	private chosen: Holding | null = null;
	private forgotten = false;
	/** Any front will do for the case (a last layer one). For the one that is loaded, and for the next. */
	private anyFront = false;
	private nextAnyFront = false;
	/** The cube's state (its own frame) before anything was loaded. */
	private known: string | null = null;
	/** The turns of the attempt, and the U turns right before it that were taken for the end of the last solution. */
	private turns: string[] = [];
	private loose: string[] = [];
	/** Turns made after the algorithm was completed, and the state they started from. */
	private early: {from: string; turns: string[]} | null = null;

	constructor(private readonly ops: FrontFinderOps<S>) {}

	/** An algorithm is loaded. */
	isReady(): boolean {
		return this.candidates.length > 0;
	}

	/** The holding the case is shown in. */
	getHolding(): Holding {
		return this.candidates[this.shown]?.holding ?? CORE_HOLDING;
	}

	/**
	 * How the cube may be held after what was done of this case, the likeliest first: as the algorithm
	 * turns it. How another solution turned it is not told by its turns, mostly it did not: as the
	 * case was held, or else as the algorithm would have, or else with any other front. [] when not
	 * known: no case was started yet, or it was forgotten. `seen`: how it is held as the gyroscope has it.
	 */
	private heldAfter(seen: Holding | null = null): Holding[] {
		if (this.forgotten) return [];
		const count = this.done ? this.algMoves.length : this.candidates[this.shown]?.last?.matchedCount ?? 0;
		if (count === 0) return this.held;
		const after = holdingAfter(this.getHolding(), this.algMoves.slice(0, count));
		if (!this.solvedOtherWay()) return [after];
		const holding = seen ?? this.getHolding();
		return [holding, after, ...holdingsWithTop(holding.topFace)];
	}

	/**
	 * The front mattered, and the cube was held with another one than chosen or as the case before had
	 * left it (the first two of `held`, the rest is any front): the member turned it.
	 */
	private wasHeldAside(chosen: Holding, seen: Holding | null): boolean {
		if (this.anyFront || this.turns.length === 0) return false;
		const holding = (this.solvedOtherWay() && seen) || this.getHolding();
		return ![chosen, this.candidates[0].holding, ...this.held.slice(0, 2)].some((right) => sameHolding(right, holding));
	}

	/** Nothing of the algorithm is done, as the shown holding has it: it can begin with the next turn. */
	isAtStart(): boolean {
		const last = this.candidates[this.shown]?.last;
		return !last || (last.matchedCount === 0 && last.bad.length === 0);
	}

	/** How the cube is held now, null when not known. */
	getHeldNow(): Holding | null {
		return this.heldAfter()[0] ?? null;
	}

	/** How the turns of this attempt have the cube: as it is shown, until something of the algorithm is done. */
	heldInAttempt(): Holding {
		const isBegun = this.done || !!this.candidates[this.shown]?.last?.matchedCount;
		return (isBegun && this.getHeldNow()) || this.getHolding();
	}

	/** How the last case left the cube, as nextHoldings goes on from there. Null when the next one starts as chosen. */
	getLeft(): Holding | null {
		return this.held[0] ?? null;
	}

	/**
	 * The cube may be held with another front than shown: a turn that fits another one is not called wrong yet.
	 * `seen`: the one the gyroscope sees. It is shown once a turn is wrong with any front.
	 */
	doubtFront(seen: Holding | null = null): void {
		this.confirmed = null;
		this.seen = seen;
	}

	/** So many slices in the attempt that the gyroscope can have lost its heading (GyroView.load). */
	hadManySlices(): boolean {
		return this.turns.filter((turn, i) => sliceOf([turn, this.turns[i - 1] ?? ''])).length >= MANY_SLICES;
	}

	/** The next case is one like the first: held as chosen in the settings. */
	forget(): void {
		this.forgotten = true;
		this.held = [];
		this.found = null;
		this.confirmed = null;
	}

	/**
	 * The holdings to load the next case with, whatever its category: the cube stays in the hand from
	 * one case to the next. Another top or front chosen in the settings forgets how it was held.
	 * `seen`: how the cube is held now with the chosen top, where the gyroscope can tell.
	 */
	nextHoldings(category: string, chosen: Holding, seen: Holding | null = null): Holding[] {
		if (this.chosen && !sameHolding(this.chosen, chosen)) this.forget();
		this.chosen = chosen;
		this.nextAnyFront = isLLCategory(category);
		const aside = this.wasHeldAside(chosen, seen);
		this.held = this.heldAfter(seen);
		if (this.held.length > 0) {
			const now = seen ?? this.held[0];
			if (this.getHolding().topFace === chosen.topFace) this.found = this.getHolding();
			// A last layer case has no front of its own: before and after one, any will do.
			if (this.nextAnyFront || this.anyFront) this.held = [now, ...this.held];
			else if (aside || !sameHolding(now, this.held[0])) this.held = sameHolding(now, chosen) ? [chosen] : [];
		}
		return holdingsForCase(category, chosen, this.held, this.found);
	}

	/**
	 * Was there a mistake in this attempt, as the shown holding sees it? Turns off the algorithm
	 * count once it was picked up again where it was left. A case solved without coming back, or
	 * back on the algorithm only further on (its last U turn), was solved another way.
	 */
	hadMistakes(): boolean {
		return (this.candidates[this.shown]?.mistakes ?? 0) > 0;
	}

	/** The case is solved, with other turns than the algorithm's. */
	solvedOtherWay(): boolean {
		const shown = this.candidates[this.shown];
		return this.done && !!shown && (shown.open > 0 || shown.bypassed);
	}

	/** The case is solved with the algorithm's own turns. */
	solvedAsWritten(): boolean {
		return this.done && !this.solvedOtherWay();
	}

	/**
	 * A new algorithm, followed from the state the cube is in. The first holding is the one shown.
	 *
	 * Returns how many of the turns made since the last algorithm was completed belong to this one
	 * (one case drilled again and again): push those last ones. The others were not meant for it,
	 * and the attempt starts from where they left the cube. A case solved another way ends with its
	 * step, so U turns right after it still belong to that solution.
	 */
	load(algMoves: string[], holdings: Holding[], solved: S, target: CaseToSolve<S> | null = null): number {
		const {early, byStep} = this;
		const from = early ? early.from : this.coreState();
		const again = byStep && algMoves.join(' ') === this.algMoves.join(' ');
		this.algMoves = algMoves;
		this.anyFront = this.nextAnyFront;
		this.seen = null;
		// A case that has its step done from the start cannot tell when it is solved.
		this.target = target && !target.done(this.ops.write(target.state)) ? target : null;
		this.afterOtherWay = byStep;
		this.byStep = false;
		this.shown = 0;
		this.done = false;
		this.forgotten = false;
		this.early = null;
		this.turns = [];
		this.loose = [];
		this.candidates = holdings.map((holding) => {
			const tracker = new SmartAlgTracker<S>(this.ops);
			const state = from === null ? null : this.ops.read(reholdFacelets(from, CORE_HOLDING, holding));
			if (state !== null) tracker.setCurrent(state);
			tracker.load(algMoves, solved);
			return {holding, tracker, ...this.fresh(tracker)};
		});

		const turns = early?.turns ?? [];
		while (turns.length > 0 && this.endsLastCase(turns[0])) this.moveStart(turns.shift() as string);
		const starts = (loose: string[]) =>
			this.candidates.some((candidate) =>
				this.probe([...loose, ...turns], candidate, loose.length).every(
					(result) => result?.verdict === 'match' || result?.verdict === 'partial'
				)
			);
		if (again || starts([]) || this.loose.some((_, i) => starts(this.loose.slice(i)))) return turns.length;
		turns.forEach((turn) => this.moveStart(turn));
		return 0;
	}

	/** What this holding makes of these turns, from the start of the attempt or one so many turns before it. */
	private probe(turns: string[], {holding, starts}: Candidate<S>, before: number): (SmartMoveResult | null)[] {
		const tracker = this.trackerFrom(starts[before]);
		return turns.map((turn) => tracker.push(heldTurn(turn, holding)));
	}

	private trackerFrom(start: S): SmartAlgTracker<S> {
		const tracker = new SmartAlgTracker<S>(this.ops);
		tracker.load(this.algMoves, start);
		return tracker;
	}

	/**
	 * Before the first turn of an attempt: may this one still belong to the case before it? That one
	 * was solved another way, so it ended with its step, and that solution can go on with a U turn.
	 */
	endsLastCase(turn: string): boolean {
		return (
			this.afterOtherWay && this.candidates.every((c) => c.last === null) && heldTurn(turn, this.getHolding())[0] === 'U'
		);
	}

	/** A turn that is not part of the attempt: it starts from where the turn left the cube. */
	moveStart(turn: string): void {
		this.loose = heldTurn(turn, this.getHolding())[0] === 'U' ? [...this.loose, turn] : [];
		this.candidates.forEach((candidate) => {
			const {holding, tracker} = candidate;
			tracker.setCurrent(this.ops.apply(tracker.getCurrent() as S, heldTurn(turn, holding)));
			tracker.rebuild();
			candidate.starts.unshift(tracker.getCurrent() as S);
		});
	}

	/** The cube's own report before the first turn: the attempt starts from it. False for a malformed one. */
	setBaseline(facelets: string): boolean {
		if (this.ops.read(facelets) === null) return false;
		this.known = facelets;
		this.candidates.forEach((candidate) => {
			const state = this.ops.read(reholdFacelets(facelets, CORE_HOLDING, candidate.holding));
			if (state === null) return;
			// A report of what is already known leaves the other possible starts open.
			if (!this.ops.same(state, candidate.starts[0])) {
				candidate.starts = [state];
				this.loose = [];
			}
			candidate.tracker.setCurrent(state);
			candidate.tracker.rebuild();
		});
		return true;
	}

	/**
	 * The cube was brought to this state for the next case: no turn before it is part of an attempt.
	 * `held`: how it was held for that, null when nobody turned it.
	 */
	arrive(facelets: string, held: Holding | null): void {
		if (held) this.held = [held];
		this.early = null;
		this.byStep = false;
		this.setBaseline(facelets);
	}

	/** The baseline was a report that already had these turns, which arrive only now. */
	takeBack(turns: string[]): void {
		this.loose = [];
		this.candidates.forEach((candidate) => {
			candidate.tracker.takeBack(turns.map((turn) => heldTurn(turn, candidate.holding)));
			candidate.starts = [candidate.tracker.getCurrent() as S];
		});
	}

	/** The attempt starts over with the cube in this state. How it was held is forgotten. */
	reset(facelets: string): void {
		this.forget();
		this.early = null;
		this.done = false;
		this.turns = [];
		this.loose = [];
		this.setBaseline(facelets);
		this.candidates.forEach((candidate) => {
			candidate.tracker.resetProgress();
			Object.assign(candidate, this.fresh(candidate.tracker));
		});
	}

	private fresh(tracker: SmartAlgTracker<S>) {
		return {
			last: null,
			mistakes: 0,
			open: 0,
			bypassed: false,
			starts: [tracker.getCurrent() as S],
		};
	}

	/**
	 * One turn the cube reported. Null when nothing is loaded, or the case is already solved.
	 * `masked`: the moves are hidden, so nothing is judged, only the end is told. `top`: the core's face
	 * the gyroscope sees on top.
	 */
	push(turn: string, masked = false, top: CubeFace | null = null): FrontFinderResult | null {
		if (this.candidates.length === 0) return null;
		if (this.done) {
			if (!this.early) this.early = {from: this.coreState() as string, turns: []};
			this.early.turns.push(turn);
			this.candidates.forEach(({holding, tracker}) => tracker.push(heldTurn(turn, holding)));
			return null;
		}
		const started = this.turns.length === 0;
		this.turns.push(turn);
		this.feed(turn, masked);
		const givenBack = this.giveBack(masked);

		const before = this.shown;
		const pending = this.decide();
		const byStep = this.stepDone((c) => c.tracker.getCurrent());
		const result = this.candidates[this.shown].last as SmartMoveResult;
		if (result.completed) this.complete(this.candidates.filter((c) => c.last?.completed).length === 1);
		return {
			...result,
			...(pending ? {verdict: 'partial', partial: true, mistake: false} : null),
			bad: this.asMade(result, top),
			...(masked || byStep ? {bad: [], partial: false, mistake: false} : null),
			...(masked ? {verdict: 'masked'} : null),
			undecided: pending && !masked && !byStep,
			started,
			completed: byStep || result.completed,
			frontChanged: this.shown !== before,
			givenBack,
		};
	}

	/**
	 * The turns off the algorithm by the sides the hand has them on. The cube can have been turned in it since
	 * the case came up: by what is done of the algorithm (after an M or an x another colour is on top), and by
	 * a slice among these turns, where the algorithm has that slice.
	 */
	private asMade({bad, matchedCount}: SmartMoveResult, top: CubeFace | null): string[] {
		if (bad.length === 0) return bad;
		const {holding} = this.candidates[this.shown];
		// A rotation that comes next is made before any turn.
		const next = this.algMoves.findIndex((move, i) => i >= matchedCount && !/^\(*[xyz]/.test(move));
		let held = holdingAfter(holding, this.algMoves.slice(0, next));
		// The one the algorithm begins with, unless the cube is seen to stand as before it.
		const atStart = this.algMoves.slice(0, next).every((move) => /^\(*[xyz]/.test(move));
		if (atStart && held.topFace !== holding.topFace && top === holding.topFace) held = holding;
		let half: string[] = [];
		return bad.map((turn) => {
			const made = renamedTurn(turn, holding, held);
			const slice = sliceIn(this.algMoves, [...half, made]);
			half = [made];
			if (slice) {
				held = holdingAfter(held, [slice]);
				half = [];
			}
			return made;
		});
	}

	/** One turn for every holding. */
	private feed(turn: string, masked: boolean): void {
		for (const candidate of this.candidates) {
			const left = this.turnsDone(candidate);
			const last = candidate.tracker.push(heldTurn(turn, candidate.holding));
			if (!last) {
				// It was at its end, and the shown holding still on the algorithm (decide): it is not held so.
				candidate.last = {...(candidate.last as SmartMoveResult), completed: false, bad: [turn], partial: false};
				continue;
			}
			candidate.last = last;
			if (last.mistake) candidate.open++;
			if (last.bad.length === 0 && !last.completed && candidate.open > 0) {
				// One turn on is that turn made the long way round (U as U' U' U').
				if (this.turnsDone(candidate) > left + 1) candidate.bypassed = true;
				else if (!masked) candidate.mistakes += candidate.open;
				candidate.open = 0;
			}
		}
	}

	/**
	 * A U turn right before the attempt was taken for the end of the last solution. No holding is on
	 * the algorithm without it, but one is when it counts: it was the first turn of this case, which
	 * is followed from there. Returns how many U turns that were.
	 */
	private giveBack(masked: boolean): number {
		if (this.loose.length === 0 || this.candidates.some((c) => this.follows(c))) return 0;
		for (let count = 1; count <= this.loose.length; count++) {
			const turns = [...this.loose.slice(-count), ...this.turns];
			const follows = this.candidates.some((candidate) => {
				const last = this.probe(turns, candidate, count).pop();
				return !!last && last.matchedCount > 0 && (last.bad.length === 0 || last.partial);
			});
			if (!follows) continue;
			this.candidates.forEach((candidate) => {
				const starts = candidate.starts.slice(count);
				const tracker = this.trackerFrom(starts[0]);
				Object.assign(candidate, {tracker, ...this.fresh(tracker), starts});
			});
			this.turns = turns;
			this.loose = [];
			turns.forEach((turn) => this.feed(turn, masked));
			return count;
		}
		return 0;
	}

	/**
	 * No holding is on the algorithm, and the case has its step done as one of them sees it (the turns
	 * from the attempt's start to this state, put on the case): the attempt ends, that one is shown.
	 * So it does where the algorithm would have ended from an earlier start: a case without a step
	 * must not stay open because its first U turn was taken for the last solution's.
	 */
	private stepDone(stateOf: (candidate: Candidate<S>) => S | null): boolean {
		const {target} = this;
		if (this.candidates.length === 0 || this.candidates.some((c) => this.follows(c))) return false;
		const solved = (c: Candidate<S>) => {
			const state = stateOf(c);
			if (state === null) return false;
			const end = this.ops.normalize(state);
			return (
				(!!target && c.starts.some((start) => target.done(this.ops.write(this.ops.carry(target.state, start, state))))) ||
				c.starts.slice(1).some((start) => this.ops.same(end, this.trackerFrom(start).getPatterns().slice(-1)[0]))
			);
		};
		const shown = this.candidates[this.shown];
		const found = solved(shown) ? shown : this.candidates.find(solved);
		if (!found) return false;
		this.shown = this.candidates.indexOf(found);
		this.byStep = true;
		this.complete(false);
		return true;
	}

	/**
	 * The cube's own report during an attempt (a safety net for a lost turn): did it reach the
	 * algorithm's end, as any holding sees it (SmartAlgTracker.reportState), or the case's step?
	 */
	reportState(facelets: string): {completed: boolean; frontChanged: boolean} {
		const before = this.shown;
		if (this.done) return {completed: false, frontChanged: false};
		const stateOf = ({holding}: Candidate<S>) => this.ops.read(reholdFacelets(facelets, CORE_HOLDING, holding));
		const reached = (c: Candidate<S>) => {
			const state = stateOf(c);
			return state !== null && c.tracker.reportState(state);
		};
		const shown = this.candidates[before];
		// Nothing the turns did not tell, and by them the shown holding is on the algorithm: it ends there.
		const told = shown && stateOf(shown);
		const on = !!told && this.follows(shown) && this.ops.same(told, shown.tracker.getCurrent() as S);
		const found = shown && reached(shown) ? shown : on ? undefined : this.candidates.find(reached);
		if (found) {
			this.shown = this.candidates.indexOf(found);
			this.complete(false);
		}
		const completed = !!found || this.stepDone(stateOf);
		// The next case goes on from there, also when the last turns were lost or come after it.
		if (completed) this.candidates.forEach((candidate) => candidate.tracker.setCurrent(stateOf(candidate) as S));
		return {completed, frontChanged: this.shown !== before};
	}

	private complete(onlyOneFits: boolean): void {
		this.done = true;
		// Another solution may have turned the cube in the hand: nothing is sure after it.
		if (this.solvedOtherWay()) this.confirmed = null;
		else if (onlyOneFits) this.confirmed = this.candidates[this.shown].holding;
	}

	/** Which holding is shown after a turn. True: the shown one fell off, another may be the real one. */
	private decide(): boolean {
		const shown = this.candidates[this.shown];
		// While it is on the algorithm it ends with its last turn, also where another holding saw its own
		// end before: an N perm with a U2 after it is solved without that U2 for whoever sits opposite.
		if (shown.last?.completed || this.follows(shown)) return false;
		const completed = this.candidates.findIndex((c) => c.last?.completed);
		if (completed >= 0) {
			this.shown = completed;
			return false;
		}

		const lead = (c: Candidate<S>) => this.turnsDone(c) - this.turnsDone(shown);
		const others = this.candidates.filter((c) => this.follows(c) && lead(c) >= 0).sort((a, b) => lead(b) - lead(a));
		if (others.length === 0) {
			// A wrong turn, however it is held: it is told by the front that was seen.
			const off = (c: Candidate<S>) => c.last?.bad.length ?? 0;
			const seen = this.candidates.findIndex((c) => !!this.seen && sameHolding(c.holding, this.seen));
			const real = this.candidates[seen];
			if (real && lead(real) >= 0 && off(real) <= off(shown)) this.shown = seen;
			return false;
		}
		if (lead(others[0]) < 2) return this.confirmed?.rotation !== shown.holding.rotation;
		this.shown = this.candidates.indexOf(others[0]);
		return false;
	}

	private follows({last}: Candidate<S>): boolean {
		return last === null || last.bad.length === 0 || last.partial;
	}

	/** Algorithm moves confirmed, cube rotations left out: nothing was turned for them. */
	private turnsDone({last}: Candidate<S>): number {
		return this.algMoves.slice(0, last?.matchedCount ?? 0).filter((move) => !/^\(*[xyz]/.test(move)).length;
	}

	/** The cube's state (its own frame) as the turns and reports have it, null before any. */
	coreState(): string | null {
		const shown = this.candidates[this.shown];
		const state = shown?.tracker.getCurrent() ?? null;
		return state === null ? this.known : reholdFacelets(this.ops.write(state), shown.holding, CORE_HOLDING);
	}
}
