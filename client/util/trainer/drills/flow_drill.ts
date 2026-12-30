/**
 * OLL to PLL without a stop: the PLL is the one the OLL leaves on the cube. The cube on the screen is
 * the drill's own; the one in the hand only turns it.
 *
 * On the OLL any front will do, and only the turns tell which one it was (FrontFinder). From then on
 * the colours of the cube are known, and stay for the PLL. Both can be solved with any algorithm: the
 * OLL ends with its step, the PLL with the solved cube. An OLL can leave no PLL: that solve ends when
 * the top is home, so its last U turn does not begin the next one.
 */
import Cube from 'cubejs';
import {caseStep} from '../case_step';
import {algTurns} from '../case_cube';
import {goesOwnWay, undoTurns} from '../fix_line';
import {FrontFinder, type CaseToSolve} from '../front_finder';
import {heldTurn, holdingsForCase, holdingsWithTop, sameHolding, type Holding} from '../holding';
import {cubeOps, inCore, inverse, seenIn, SOLVED, TOP_TURNS, type CubeState} from './cube_ops';
import {DrillBase, NO_TIME, runs, stands} from './drill_base';
import {FlowOrder, pllWays, topTurnsLeft, type PllWay} from './flow_cases';
import type {DrillCase, DrillMoves, DrillTarget, FlowPhase, FlowSettings, FlowSolve, FlowView} from './types';

export interface FlowDrillInput {
	/** The OLL and PLL cases of the library, with the algorithms chosen for them. */
	olls: DrillCase[];
	plls: DrillCase[];
	holding: Holding;
	settings: FlowSettings;
	random?: () => number;
}

const line = (moves: string[]): DrillMoves => ({moves, done: 0, tone: null, fix: []});
const pllLine = ({first, moves, last}: PllWay) => line([...TOP_TURNS[first], ...moves, ...TOP_TURNS[last]]);

export class FlowDrill extends DrillBase<FlowView, FlowSettings> {
	private readonly olls: DrillCase[];
	private readonly ways: Map<string, PllWay>;
	private readonly random: () => number;
	private order: FlowOrder;
	chosen: Holding;
	private settings: FlowSettings;

	private status: FlowView['status'] = 'ready';
	private phase: FlowPhase = 'oll';
	private solves: FlowSolve[] = [];
	/** How the cube is held, as far as the turns tell. */
	private holding: Holding;

	private oll: DrillCase;
	/** The OLL as it is seen, the same whichever front it is held with. */
	private start: CubeState;
	private heldAtStart: Holding;
	private ollClean = true;
	/** The PLL on the cube. Null before the OLL is done, and when none was left. */
	private pll: PllWay | null = null;
	/** The PLL's algorithm is done, or none was left: these turns were made since. Null before. */
	private rest: string[] | null = null;
	/** Quarters the top is to be turned then, as the line has it. */
	private last = 0;

	private finder: FrontFinder<CubeState>;
	/** The turns the finder is to have, as one state. */
	private followed: CubeState;
	/** It has not got them all: some were lost and came at once. */
	private behind = false;
	private line: DrillMoves = line([]);
	/** Moves on the line before the ones the finder follows. */
	private lead = 0;
	private ownWay = false;
	/** The cube is held as its turns left it, not only as the case is shown. */
	private isTurned = false;
	/** Of this round: one chosen after its end is for the next. */
	private target: DrillTarget;

	private ollFrom = 0;
	private recognitionFrom = 0;
	private pllFrom = 0;

	constructor({olls, plls, holding, settings, random = Math.random}: FlowDrillInput) {
		super();
		this.olls = olls.filter((one) => algTurns(one.algorithm));
		this.ways = pllWays(plls);
		this.random = random;
		this.order = new FlowOrder(this.olls, this.ways, random);
		this.chosen = holding;
		this.settings = settings;
		this.target = settings.target;
		this.deal(holding);
	}

	retry(): void {
		if (this.status === 'done') return;
		this.isTurned = false;
		this.begin(this.heldAtStart);
		this.changed();
	}

	finish(): void {
		this.status = 'done';
		this.changed();
	}

	restart(): void {
		this.target = this.settings.target;
		this.solves = [];
		this.order = new FlowOrder(this.olls, this.ways, this.random);
		this.isTurned = false;
		this.deal(this.chosen);
		this.changed();
	}

	set(settings: Partial<FlowSettings>): void {
		this.settings = {...this.settings, ...settings};
		if (this.status === 'done') return;
		this.target = this.settings.target;
		if (this.reached()) this.finish();
		else this.changed();
	}

	hold(holding: Holding): void {
		this.chosen = holding;
		if (this.status === 'done') return;
		this.isTurned = false;
		this.begin(holding);
		this.changed();
	}

	see(holding: Holding): void {
		if (this.status !== 'ready' || holding.topFace !== this.chosen.topFace || sameHolding(holding, this.holding)) return;
		this.begin(holding);
		this.changed();
	}

	heldNow(): Holding | null {
		const {phase, pll, line, finder, holding} = this;
		if (!this.isTurned || line.tone === 'wrong') return null;
		// While a PLL is looked at the finder has the OLL still.
		const isFollowed = phase === 'oll' || (phase === 'pll' && pll);
		return (isFollowed && finder.getHeldNow()) || holding;
	}

	protected step(turn: string | null, at: number, by: CubeState): void {
		if (this.status === 'done') return;
		this.isTurned = true;
		if (this.status === 'ready') {
			this.status = 'running';
			this.ollFrom = at;
		}
		if (this.phase === 'oll') this.stepOll(turn, at, by);
		else if (this.phase === 'recognition' && turn && heldTurn(turn, this.holding)[0] === 'U') this.turnTop();
		else this.stepPll(turn, at, by);
		this.changed();
	}

	private reached(): boolean {
		return this.target !== null && this.solves.length >= this.target;
	}

	/** The next OLL. `held`: how the last solve left the cube in the hand. */
	private deal(held: Holding): void {
		const {oll, state} = this.order.next();
		this.oll = oll;
		this.start = state;
		this.begin(held);
	}

	/** This OLL from its start, the clock waits for the first turn. */
	private begin(held: Holding): void {
		const moves = algTurns(this.oll.algorithm)!;
		const holdings = holdingsForCase('OLL', this.chosen, [held], null);
		this.status = 'ready';
		this.phase = 'oll';
		this.heldAtStart = held;
		this.pll = null;
		this.line = line(moves);
		this.lead = 0;
		this.follow(moves, holdings, {state: this.start, done: caseStep('OLL', '')!});
		this.drawOll(holdings[0]);
	}

	/** The OLL held with this front, in the colours it has then, and the turns made on it. */
	private drawOll(holding: Holding): void {
		this.holding = holding;
		this.cube = inCore(this.start, holding).multiply(this.followed);
	}

	private stepOll(turn: string | null, at: number, by: CubeState): void {
		const done = this.track(turn, by);
		const holding = this.finder.getHolding();
		const changed = !sameHolding(holding, this.holding);
		if (changed) this.drawOll(holding);
		if (!changed && !done) return;
		const now = this.finder.getHeldNow() ?? holding;
		this.told = {holding, moves: this.line.moves, now, changed, followed: this.finder.solvedAsWritten()};
		if (!done) return;
		this.asWritten = this.told.followed;

		this.ollClean = !this.finder.hadMistakes();
		this.holding = now;
		this.recognitionFrom = at;
		const seen = this.seen();
		const left = topTurnsLeft(seen);
		if (left === 0) this.finishSolve(at, this.holding);
		else if (left === null) {
			this.phase = 'recognition';
			this.pll = this.ways.get(seen.asString()) ?? null;
			this.line = this.pll ? pllLine(this.pll) : line([]);
		} else {
			this.phase = 'pll';
			this.rest = [];
			this.last = left;
			this.line = line(TOP_TURNS[left]);
		}
	}

	/** A turn of the top layer while the PLL is looked at: the one its algorithm needs first, or to see it better. */
	private turnTop(): void {
		const now = this.ways.get(this.seen().asString());
		if (!this.pll || !now) return;
		const {first, last} = this.pll;
		if (now.last === last && now.first === 0) this.line = {...this.line, done: TOP_TURNS[first].length, tone: null};
		else if (now.last === last && first === 2 && now.first !== 2) this.line = {...this.line, done: 0, tone: 'half'};
		else {
			this.pll = now;
			this.line = pllLine(now);
		}
	}

	private stepPll(turn: string | null, at: number, by: CubeState): void {
		if (this.phase === 'recognition') {
			this.phase = 'pll';
			this.pllFrom = at;
			this.rest = null;
			if (this.pll) this.beginPll(this.pll, turn, this.cube.clone().multiply(inverse(by)));
		}
		if (this.pll && this.rest === null) {
			if (this.track(turn, by)) {
				this.rest = [];
				this.last = this.pll.last;
			}
			this.holding = this.finder.getHolding();
		} else if (this.rest && turn) this.rest.push(heldTurn(turn, this.holding));

		const left = topTurnsLeft(this.seen());
		if (left === 0) this.finishSolve(at, (this.pll && this.rest && this.finder.getHeldNow()) ?? this.holding);
		else if (this.rest) this.lineRest(this.rest, left);
	}

	/**
	 * The first turn of the PLL's algorithm tells with which front it is made: as the cube was held, or
	 * another one the PLL needs no top turn for. The colours stay, only the cube was turned in the hand.
	 */
	private beginPll(pll: PllWay, turn: string | null, cube: CubeState): void {
		const wayFrom = (holding: Holding) => this.ways.get(seenIn(cube, holding).asString())!;
		const begins = (holding: Holding) => {
			this.follow(pll.moves, [holding], null);
			const verdict = turn && this.finder.push(turn)?.verdict;
			return verdict === 'match' || verdict === 'partial';
		};
		const others = holdingsWithTop(this.holding.topFace).filter(
			(holding) => !sameHolding(holding, this.holding) && wayFrom(holding).first === 0
		);
		const now = wayFrom(this.holding);
		if (now.first === 0) {
			this.follow(pll.moves, [this.holding, ...others], null);
			this.lead = TOP_TURNS[pll.first].length;
			return;
		}
		this.lead = 0;
		const held = others.filter(begins);
		if (held.length > 0) {
			this.pll = wayFrom(held[0]);
			this.follow(pll.moves, held, null);
		} else {
			// The top turn it needs was not made.
			this.pll = now;
			this.follow([...TOP_TURNS[now.first], ...now.moves], [this.holding], null);
		}
		this.line = pllLine(this.pll);
	}

	/** Only the top is to be turned home. */
	private lineRest(rest: string[], left: number | null): void {
		const moves = this.line.moves.slice(0, this.line.moves.length - TOP_TURNS[this.last].length);
		const done = moves.length;
		if (left === null) this.line = {...this.line, done, tone: 'wrong', fix: goesOwnWay(false, rest) ? [] : undoTurns(rest)};
		else if (rest.length > 0 && this.last === 2 && left !== 2) this.line = {...this.line, done, tone: 'half', fix: []};
		else {
			this.last = left;
			this.line = {...line([...moves, ...TOP_TURNS[left]]), done};
		}
	}

	private follow(moves: string[], holdings: Holding[], target: CaseToSolve<CubeState> | null): void {
		this.finder = new FrontFinder<CubeState>(cubeOps);
		this.finder.setBaseline(SOLVED);
		this.finder.load(moves, holdings, new Cube(), target);
		this.followed = new Cube();
		this.behind = false;
		this.ownWay = false;
	}

	/** One turn for the finder and the line. True when what it follows is done. */
	private track(turn: string | null, by: CubeState): boolean {
		this.followed = this.followed.clone().multiply(by);
		const result = turn && this.finder.push(turn);
		if (!turn) this.behind = true;
		if (result) {
			const {bad, partial, undecided, matchedCount} = result;
			this.ownWay = goesOwnWay(this.ownWay, bad, this.line.moves);
			const tone = undecided || bad.length === 0 ? null : partial ? 'half' : 'wrong';
			const fix = tone === 'wrong' && !this.ownWay ? undoTurns(bad, this.line.moves) : [];
			this.line = {...this.line, done: this.lead + matchedCount, tone, fix};
			if (result.completed) return true;
		}
		return this.behind && this.finder.reportState(this.followed.asString()).completed;
	}

	private seen(): CubeState {
		return seenIn(this.cube, this.holding);
	}

	/** `held`: how the solve left the cube in the hand. */
	private finishSolve(at: number, held: Holding): void {
		const {pll, oll, ollFrom, recognitionFrom, pllFrom} = this;
		const solve: FlowSolve = {
			index: this.solves.length + 1,
			oll,
			ollMs: recognitionFrom - ollFrom,
			pll: pll && {case: pll.case, recognitionMs: pllFrom - recognitionFrom, solveMs: at - pllFrom},
			totalMs: at - ollFrom,
			clean: this.ollClean && !(pll && this.finder.hadMistakes()),
		};
		this.solves = [...this.solves, solve];
		if (pll) this.asWritten = !!this.rest && this.finder.solvedAsWritten();
		if (pll) this.order.came(pll.case);
		if (this.reached()) this.status = 'done';
		else this.deal(held);
	}

	protected look(): FlowView {
		const {status, phase, solves, ollFrom, recognitionFrom, pllFrom} = this;
		const running = status === 'running';
		// None while only the top is to be turned home: no PLL was left.
		const withPll = running && this.pll !== null;
		const time = (one: FlowPhase, from: number, to: number) => (phase === one ? runs(from) : stands(to - from));
		return {
			status,
			target: this.target,
			index: status === 'done' ? solves.length : solves.length + 1,
			clock: running ? runs(ollFrom) : stands(solves[solves.length - 1]?.totalMs ?? null),
			facelets: this.cube.asString(),
			holding: this.holding,
			phase,
			phases: {
				oll: running ? time('oll', ollFrom, recognitionFrom) : NO_TIME,
				recognition: withPll ? time('recognition', recognitionFrom, pllFrom) : NO_TIME,
				pll: withPll && phase === 'pll' ? runs(pllFrom) : NO_TIME,
			},
			oll: this.oll,
			pll: this.pll?.case ?? null,
			named: running && phase !== 'recognition',
			line: this.line,
			solves,
		};
	}
}
