import Cube from 'cubejs';
import {normalizeMove} from '../../../shared/util/solve/notation';
import {countHTM} from '../../../shared/util/solve/move_counter';

/** A move of the solve, `atMs` from the first move (the moment the timer started). */
export interface ReelTurn {
	turn: string;
	atMs: number;
}

/** One step of the breakdown, in solve order. */
export interface ReelPhase {
	key: string;
	durationMs: number;
	skipped?: boolean;
}

export interface ReelTimelineInput {
	/** 54 facelets when the timer started. */
	startState: string;
	turns: ReelTurn[];
	/** The time the clock stops at. */
	timeMs: number;
	/** The time the cube measured, without the user's added time: TPS is taken over it, as on the timer. */
	measuredMs: number;
	phases?: ReelPhase[];
}

export interface ReelFrame {
	/** Clock shown on this frame, clamped to 0..timeMs. */
	elapsedMs: number;
	/** The moment asked for, not clamped: the footage keeps running before and after the solve. */
	atMs: number;
	facelets: string;
	moves: number;
	tps: number;
	/** Index of the running phase; phases.length once all are done, -1 without phases. */
	phaseIndex: number;
	/** Per phase: its full time once done, the running time while current, null before. */
	phaseMs: (number | null)[];
}

export interface ReelTimeline {
	at(ms: number): ReelFrame;
	/** Facelets after each number of moves, from the start state on. */
	states: readonly string[];
	timeMs: number;
	totalMoves: number;
	finalTps: number;
}

// Below this the live TPS swings wildly on the first two or three moves.
const TPS_MIN_MS = 500;

function tps(moves: number, ms: number): number {
	return ms > 0 ? Math.floor((moves / (ms / 1000)) * 10) / 10 : 0;
}

export function createReelTimeline({startState, turns, timeMs, measuredMs, phases = []}: ReelTimelineInput): ReelTimeline {
	const moves = turns.map((t) => normalizeMove(t.turn));
	const times = turns.map((t) => t.atMs);

	// states[i]: facelets after the first i moves; htm[i]: HTM of the first i moves.
	const states: string[] = [startState];
	const htm: number[] = [0];
	const cube = Cube.fromString(startState);
	for (let i = 0; i < moves.length; i++) {
		if (moves[i]) {
			try {
				cube.move(moves[i]);
			} catch {
				// Unknown move: the cube stays as it was, like the phase engine.
			}
		}
		states.push(cube.asString());
		htm.push(countHTM(moves.slice(0, i + 1).filter(Boolean)));
	}

	const ends: number[] = [];
	let acc = 0;
	for (const p of phases) {
		acc += p.skipped ? 0 : Math.max(0, p.durationMs);
		ends.push(acc);
	}

	const totalMoves = htm[htm.length - 1];

	return {
		states,
		timeMs,
		totalMoves,
		// Two decimals, the number the timer shows for the solve.
		finalTps: measuredMs > 0 ? Number((totalMoves / (measuredMs / 1000)).toFixed(2)) : 0,
		at(ms) {
			const elapsedMs = Math.max(0, Math.min(ms, timeMs));
			// Moves done by this moment: binary search on the sorted move times.
			let lo = 0;
			let hi = times.length;
			while (lo < hi) {
				const mid = (lo + hi) >> 1;
				if (times[mid] <= ms) lo = mid + 1;
				else hi = mid;
			}
			const done = ms >= timeMs ? times.length : lo;

			let phaseIndex = phases.length ? phases.length : -1;
			const phaseMs: (number | null)[] = phases.map((p, i) => {
				const start = i ? ends[i - 1] : 0;
				if (elapsedMs >= ends[i] || ms >= timeMs) return p.skipped ? 0 : ends[i] - start;
				if (phaseIndex === phases.length) phaseIndex = i;
				return elapsedMs >= start ? elapsedMs - start : null;
			});

			return {
				elapsedMs,
				atMs: ms,
				facelets: states[done],
				moves: htm[done],
				tps: elapsedMs < TPS_MIN_MS ? 0 : tps(htm[done], Math.min(elapsedMs, measuredMs)),
				phaseIndex,
				phaseMs,
			};
		},
	};
}
