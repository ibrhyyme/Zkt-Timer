/**
 * The cube in the hand, to find a turn that never arrived. A drill puts the turns on a cube of its
 * own, so what counts here is only the difference between the cube's report and the turns it sent.
 *
 * A report and the turns it has in it do not always come in order: one that does not fit is held for
 * a moment, the missing turn may be on its way.
 */
import Cube from 'cubejs';
import {inverse, readCube, sameCube, turned, type CubeState} from './cube_ops';

export const ARRIVES_MS = 300;
/** Reports this many turns old can still come in. */
const OLD_REPORTS = 12;

const TURNS = [...'URFDLB'].flatMap((face) => [face, `${face}'`, `${face}2`]);

/** What was lost: the turns between the two states as one state, and as a turn when it was one and the last. */
export interface Lost {
	by: CubeState;
	turn: string | null;
	at: number;
}

export class Hand {
	private state: CubeState | null = null;
	private old: CubeState[] = [];
	private doubt: {state: CubeState; turns: number; at: number} | null = null;
	/** Turns to come that the state has already (takeBack). */
	private counted = 0;
	/** The state is a report, no turn came after it. */
	private reported = false;

	/** The cube is gone: it can be in any state when it is back. */
	forget(): void {
		Object.assign(this, {state: null, old: [], doubt: null, counted: 0, reported: false});
	}

	/** The last report does not fit: a turn is on its way, or lost. */
	isWaiting(): boolean {
		return this.doubt !== null;
	}

	/** False when the state has this turn already. */
	turn(turn: string): boolean {
		if (this.counted > 0) {
			this.counted--;
			return false;
		}
		this.reported = false;
		if (!this.state) return true;
		this.old = [this.state, ...this.old].slice(0, OLD_REPORTS);
		this.state = turned(this.state, turn);
		if (this.doubt) {
			if (sameCube(this.state, this.doubt.state)) this.doubt = null;
			else {
				this.doubt.state = turned(this.doubt.state, turn);
				this.doubt.turns++;
			}
		}
		return true;
	}

	/** The reported state had these turns, which come only now. */
	takeBack(turns: string[]): void {
		if (this.reported) this.counted = turns.length;
	}

	report(facelets: string, at: number): Lost | null {
		const state = readCube(facelets);
		if (!state) return null;
		if (!this.state || sameCube(state, this.state)) {
			this.state = state;
			this.doubt = null;
			this.reported = true;
			return null;
		}
		if (this.old.some((one) => sameCube(one, state))) return null;
		// The same turn is missing in two reports with turns between them: it is not on its way.
		if (this.doubt && this.doubt.turns > 0 && sameCube(this.doubt.state, state)) return this.adopt();
		if (!this.doubt || !sameCube(this.doubt.state, state)) this.doubt = {state, turns: 0, at};
		this.reported = false;
		return null;
	}

	/** The turn that should have come by now is lost. */
	check(now: number): Lost | null {
		return this.doubt && this.doubt.turns === 0 && now - this.doubt.at >= ARRIVES_MS ? this.adopt() : null;
	}

	private adopt(): Lost {
		const {state, turns, at} = this.doubt!;
		const from = this.state!;
		const turn = turns === 0 ? TURNS.find((one) => sameCube(turned(from, one), state)) ?? null : null;
		this.old = [from, ...this.old].slice(0, OLD_REPORTS);
		this.state = state;
		this.doubt = null;
		this.reported = true;
		return {by: new Cube().multiply(inverse(from)).multiply(state), turn, at};
	}
}
