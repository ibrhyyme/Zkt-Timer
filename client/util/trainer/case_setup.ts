/**
 * Puts a case on the cube in the hand before it is solved: a solver's turns from the state the cube is
 * in to the case, followed one by one.
 *
 * The turns are written for one holding, and the cube may be held another way: another top or front.
 * The turns tell. Whoever holds it so makes, turn for turn, what the screen says, as they see the cube,
 * so every holding has a reader (Reader), and what a turn costs them says how badly the screen explains it.
 *
 *  - The shown holding gives way when the turns so far cost another one less. The others begin BEHIND,
 *    as one turn that the shown one cannot explain is a mistake. A second one, that another holding
 *    explains as well as the first, is not.
 *  - A reader knows what the screen said before, too. Who makes both turns of a hint does not see that
 *    the first one changed it, and who missed a turn reads on from memory.
 *  - The costs stay when the turns are planned anew, and from case to case nothing is ever sure: the
 *    cube can be put down and taken up another way.
 */
import Cube from 'cubejs';
import type {CubeFace} from '../../components/trainer/types';
import {solverTurns} from './case_scramble';
import {cubeOps, inverse, readCube, sameCube, seenIn, turned, type CubeState} from './drills/cube_ops';
import {Hand, type Lost} from './drills/hand';
import type {DrillMoves} from './drills/types';
import {undoTurns} from './fix_line';
import {CORE_HOLDING, heldTurn, holdingsWithTop, sameHolding, type Holding} from './holding';
import {SmartAlgTracker, type SmartMoveResult} from './smart_alg_tracker';

/** So many turns off get a hint to take them back. After more, new turns from where the cube is are shorter. */
const FIX_MOVES = 2;
/**
 * What a turn costs a reader: they left out a move and made the next, or made any other. With these and
 * BEHIND all of 68000 trials ended. A slip of someone who holds the cube as shown cost them four moves
 * at most, and another holding was found in 8 (5 in 99 of 100).
 */
const LEFT_OUT = 2;
const WRONG = 3;
/** The others are so far behind the shown holding at first, and never further. */
const BEHIND = 3;
/**
 * What the gyroscope sees counts as one turn, no more: it can be a quarter off. Without it a third of those
 * who made three turns at random got a list for a hold that was not theirs, with it one in twenty.
 */
const SEEN = 3;
/** So many things a reader may be on, of all the screen said. */
const MEMORY = 4;
/** The two quarters of a double turn come this close. */
const DOUBLE_MS = 300;

/** Every way to hold a cube. */
export const HOLDINGS = (['U', 'D', 'F', 'B', 'R', 'L'] as CubeFace[]).flatMap(holdingsWithTop);

/** The moves someone may go on with, off the screen or from memory, and what it cost to believe that. */
interface Reading {
	left: string[];
	cost: number;
	/** The first of them is the rest of a double turn. */
	half: boolean;
}

/** Someone who holds the cube this way. */
interface Reader {
	holding: Holding;
	/** Against the shown holding: less than nothing explains the turns better. */
	cost: number;
	memory: Reading[];
}

/** This turn is the move, or half of it. */
const makes = (turn: string, move: string | undefined) =>
	!!move && (move === turn || (move.endsWith('2') && move[0] === turn[0]));

export class CaseSetup {
	/** The turns to make and how far they are. Null: the cube shows the case, or no solver takes it there. */
	line: DrillMoves | null = null;
	/** How the cube is held, as far as the turns tell. */
	holding: Holding = CORE_HOLDING;
	/** The case, as it is seen. */
	private target: CubeState | null = null;
	/** The cube in the hand (its own frame), and as it was when these turns were planned. */
	private cube: CubeState = new Cube();
	private from: CubeState = this.cube;
	/** The turns made since, and the last one, whenever that was. */
	private turns: string[] = [];
	private before = {turn: '', at: 0};
	private tracker = new SmartAlgTracker<CubeState>(cubeOps);
	private last: SmartMoveResult | null = null;
	/** The likeliest first. */
	private readers: Reader[] = [];
	/** How often the turns were planned anew since one of them was made. */
	private renewed = 0;
	/** Its state is only a guess until it reports. */
	private guessed = false;
	private hand = new Hand();

	/**
	 * `target`: the case as it is seen, 54 facelets, null when nothing is known to lead there. `cube`: the
	 * one in the hand, in its own frame; `guessed`: it did not report yet. `holdings`: how the case may be
	 * shown, the likeliest first.
	 */
	begin(target: string | null, cube: string, holdings: Holding[], guessed = false): void {
		this.target = target && readCube(target);
		this.holding = holdings[0];
		this.guessed = guessed;
		this.stand(readCube(cube) ?? new Cube());
		this.readers = [...holdings, ...HOLDINGS.filter((one) => !holdings.some((other) => sameHolding(one, other)))].map(
			(holding, i) => ({holding, cost: i === 0 ? 0 : BEHIND, memory: []})
		);
		this.renewed = 0;
		// It can be on the case already, held one of these ways.
		this.plan(holdings.find((holding) => this.shows(holding)) ?? holdings[0]);
	}

	/** The cube in the hand, 54 facelets in its own frame. */
	getCube(): string {
		return this.cube.asString();
	}

	/** Nothing is turned yet, or it was all taken back: how it is held can be seen now. */
	isAtStart(): boolean {
		return !this.last || (this.last.matchedCount === 0 && this.last.bad.length === 0);
	}

	/** The turns were planned anew twice, and none of them was made: the member needs to know how to hold the cube. */
	isLost(): boolean {
		return this.renewed > 1;
	}

	/** `seen`: how the cube is held, where the gyroscope knows. */
	turn(turn: string, at: number, seen: Holding | null = null): void {
		const doubled = this.before.turn === turn && at - this.before.at < DOUBLE_MS;
		this.before = {turn, at};
		const lost = this.find(this.hand.check(at));
		if (this.hand.turn(turn)) this.cube = turned(this.cube, turn);
		else if (!lost) return;
		if (lost) {
			this.plan(this.holding);
			return;
		}
		this.weigh(turn);
		this.turns.push(turn);
		this.last = this.tracker.push(heldTurn(turn, this.holding));
		if (this.follows()) this.renewed = 0;
		else if (doubled && this.turns.length === 1) {
			// Half of a double turn brought this list, and nobody has read it yet.
			this.plan(this.holding);
			return;
		} else {
			const found = this.findHolding(seen);
			if (found) {
				this.holding = found;
				this.level();
				if (this.leads(found)) this.track(this.turns);
				else {
					this.renew();
					return;
				}
			}
		}
		this.show();
	}

	/** The state the cube reports. True when it does not fit: a turn is on its way or lost, `check` tells in a while. */
	report(facelets: string, at: number): boolean {
		const state = readCube(facelets);
		if (!state) return false;
		if (this.guessed || this.shows(this.holding, state)) {
			this.guessed = false;
			if (sameCube(state, this.cube)) return false;
			this.stand(state);
			this.plan(this.holding);
		} else if (this.find(this.hand.report(facelets, at) ?? this.hand.check(at))) this.plan(this.holding);
		return this.hand.isWaiting();
	}

	/** ARRIVES_MS after a report: the turn it was ahead of never came. */
	check(now: number): void {
		if (this.find(this.hand.check(now))) this.plan(this.holding);
	}

	/** The report had these turns already, which arrive only now. */
	takeBack(turns: string[]): void {
		this.hand.takeBack(turns);
	}

	private find(lost: Lost | null): boolean {
		if (lost) this.cube = this.cube.clone().multiply(lost.by);
		return lost !== null;
	}

	private stand(cube: CubeState): void {
		this.cube = cube;
		this.hand.forget();
		this.hand.report(cube.asString(), 0);
	}

	private shows(holding: Holding, cube = this.cube): boolean {
		return !!this.target && sameCube(seenIn(cube, holding), this.target);
	}

	/** The turns on the screen lead to the case in this holding, too. */
	private leads(holding: Holding): boolean {
		return sameCube(turned(seenIn(this.from, holding), ...this.line!.moves), this.target);
	}

	/** What this one reads on leads there from here: for them nothing changes on the screen. */
	private goesOn({holding, memory}: Reader): boolean {
		return this.leads(holding) && sameCube(turned(seenIn(this.cube, holding), ...memory[0].left), this.target);
	}

	/** On the way, or half through a turn of it. */
	private follows(): boolean {
		return this.last!.bad.length === 0 || this.last!.partial;
	}

	/** What this turn costs everyone. */
	private weigh(turn: string): void {
		const {moves, done, tone, fix} = this.line!;
		const screen: string[] = [...fix, ...moves.slice(done)];
		this.readers.forEach((reader) => {
			const made = heldTurn(turn, reader.holding);
			const readings = new Map<string, Reading>();
			const add = (left: string[], cost: number, half = false) => {
				const key = left.join(' ');
				const was = readings.get(key);
				if (!was || cost < was.cost) readings.set(key, {left, cost, half});
			};
			[{left: screen, cost: reader.cost}, ...reader.memory].forEach(({left, cost}) => {
				const make = (i: number, cost: number) => {
					const half = left[i].endsWith('2');
					// The screen can ask for the other half of it.
					if (!half || (tone === 'half' && left === screen)) add(left.slice(i + 1), cost);
					if (half) add([made, ...left.slice(i + 1)], cost, true);
				};
				if (makes(made, left[0])) make(0, cost);
				if (makes(made, left[1])) make(1, cost + LEFT_OUT);
				add(left.slice(1), cost + WRONG);
				// A half turn is one mistake.
				add([made, ...left.slice(1)], cost + WRONG, true);
			});
			reader.memory = [...readings.values()].sort((a, b) => a.cost - b.cost).slice(0, MEMORY);
			reader.cost = reader.memory[0].cost;
		});
		this.level();
	}

	private shown(): Reader {
		return this.readers.find(({holding}) => sameHolding(holding, this.holding))!;
	}

	/** Costs count from the shown holding. */
	private level(): void {
		const {cost} = this.shown();
		this.readers.forEach((reader) => {
			const off = reader.cost - Math.min(reader.cost - cost, BEHIND);
			reader.cost -= off;
			reader.memory.forEach((reading) => (reading.cost -= off));
		});
	}

	/** The cube turned out to be held another way than the turns are written for. */
	private findHolding(seen: Holding | null): Holding | null {
		const costOf = ({holding, cost}: Reader) => cost - (seen && sameHolding(holding, seen) ? SEEN : 0);
		const others = this.readers.filter((one) => one !== this.shown());
		const least = Math.min(...others.map(costOf));
		const likeliest = others.filter((one) => costOf(one) === least);
		const steady = likeliest.find((one) => this.goesOn(one));
		if (least < costOf(this.shown())) {
			// Half through a double turn no list can be planned.
			return (steady ?? likeliest.find(({memory}) => !memory[0].half))?.holding ?? null;
		}
		return least === costOf(this.shown()) ? (steady?.holding ?? null) : null;
	}

	/** What the screen says after a turn, the list planned anew where that is shorter. */
	private show(): void {
		const {moves, tone} = this.line!;
		const {matchedCount, bad, partial, completed} = this.last!;
		// Half of the turn to make can be what is left to take back: the hint stays to its end.
		const fix = partial && tone !== 'wrong' ? [] : undoTurns(bad);
		if (completed || this.shows(this.holding)) this.plan(this.holding);
		else if (fix.length > FIX_MOVES) this.renew();
		else this.line = {moves, done: matchedCount, tone: fix.length > 0 ? 'wrong' : partial ? 'half' : null, fix};
	}

	private renew(): void {
		this.plan(this.holding);
		this.renewed++;
	}

	private plan(holding: Holding): void {
		this.holding = holding;
		this.from = this.cube;
		const way = this.target && inverse(seenIn(this.cube, holding)).multiply(this.target);
		const moves = (way && solverTurns(way.asString()))?.split(' ').filter(Boolean) ?? [];
		this.line = moves.length > 0 ? {moves, done: 0, tone: null, fix: []} : null;
		this.track([]);
	}

	/** The list followed from its start by these turns. */
	private track(turns: string[]): void {
		this.turns = turns;
		this.last = null;
		this.tracker = new SmartAlgTracker<CubeState>(cubeOps);
		// Only the turns count, wherever the cube is.
		this.tracker.load(this.line?.moves ?? [], new Cube());
		turns.forEach((turn) => (this.last = this.tracker.push(heldTurn(turn, this.holding))));
	}
}
