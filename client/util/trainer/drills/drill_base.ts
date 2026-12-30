import Cube from 'cubejs';
import type {Drill, DrillClock, DrillInput, DrillTurn, HeldTold} from './types';
import {turned, type CubeState} from './cube_ops';
import {Hand, type Lost} from './hand';
import {TurnClock} from './turn_clock';
import type {Holding} from '../holding';

export const NO_TIME: DrillClock = {from: null, ms: null};
export const stands = (ms: number | null): DrillClock => ({from: null, ms});
export const runs = (from: number): DrillClock => ({from, ms: null});

/** What both drills do alike: the store the screens read, and the way from a turn to the drill's cube. */
export abstract class DrillBase<View, Settings> implements Drill<View, Settings>, DrillInput {
	/** The cube on the screen, in the cube's own frame. It has nothing to do with how the one in the hand stands. */
	protected cube: CubeState;
	told: HeldTold | null = null;
	private hand = new Hand();
	private clock = new TurnClock();
	private listeners = new Set<() => void>();
	private shown: View | null = null;

	get view(): View {
		if (!this.shown) this.shown = this.look();
		return this.shown;
	}

	subscribe = (listener: () => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	turn({turn, at, cubeAt}: DrillTurn): void {
		this.told = null;
		this.find(this.hand.check(at));
		if (!this.hand.turn(turn)) return;
		this.put(turn, this.clock.read(at, cubeAt), turned(new Cube(), turn));
	}

	report(facelets: string, at: number): void {
		this.told = null;
		this.find(this.hand.report(facelets, at));
	}

	takeBack(turns: string[]): void {
		this.hand.takeBack(turns);
	}

	tick(now: number): void {
		this.told = null;
		this.find(this.hand.check(now));
	}

	interrupt(): void {
		this.hand.forget();
		this.retry();
	}

	see(_holding: Holding): void {}

	/** The algorithm that ended last was made as written: its turns say how the cube is held after it. */
	asWritten = false;

	/** How the turns have the cube in the hand now, null where they do not tell. */
	heldNow(): Holding | null {
		return null;
	}

	abstract readonly chosen: Holding;
	abstract retry(): void;
	abstract finish(): void;
	abstract restart(): void;
	abstract set(settings: Partial<Settings>): void;
	abstract hold(holding: Holding): void;

	protected abstract look(): View;
	/** `by` was put on the cube: this turn, or null when more than one was lost and came at once. */
	protected abstract step(turn: string | null, at: number, by: CubeState): void;

	protected changed(): void {
		this.shown = null;
		this.listeners.forEach((listener) => listener());
	}

	private find(lost: Lost | null): void {
		if (lost) this.put(lost.turn, this.clock.read(lost.at), lost.by);
	}

	private put(turn: string | null, at: number, by: CubeState): void {
		this.cube = this.cube.clone().multiply(by);
		this.step(turn, at, by);
	}
}
