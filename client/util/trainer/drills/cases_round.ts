/**
 * The round of an endless practice that goes through a category's cases: what was solved, how many are
 * to come, and the times on the screen. The case is followed by the study screen's cube
 * (TrainerSmartCube), which tells here what becomes of it; the next one is dealt by the trainer's own
 * queue.
 *
 * A pure reducer without React. All times are milliseconds, `Date.now()` is the clock.
 */
import {NO_TIME, runs, stands} from './drill_base';
import type {DrillCase, DrillClock, DrillTarget} from './types';

export interface CaseSolve {
	index: number;
	case: DrillCase;
	/** From the case on the screen to its first turn. Null for the first case and after a pause. */
	recognitionMs: number | null;
	executionMs: number;
	totalMs: number;
	/** No wrong turn taken back in it. Another algorithm is no mistake. */
	clean: boolean;
}

export interface CasesRound {
	target: DrillTarget;
	/** The oldest first. */
	solves: CaseSolve[];
	/** The target is reached or `finish` was called: the summary is shown. */
	over: boolean;
	/** When the case came up, null where the time to its first turn does not count. */
	shownAt: number | null;
	/** Its first turn. */
	startedAt: number | null;
	/** A case was just solved: the next one comes at once, its recognition counts. */
	goesOn: boolean;
}

/** What becomes of the case on the cube. */
export type CaseEvent =
	| {type: 'shown'; at: number}
	/** Again with an earlier time when turns before it turn out to belong to it. */
	| {type: 'started'; at: number}
	| {type: 'solved'; case: DrillCase; ms: number; clean: boolean};

type RoundEvent =
	| CaseEvent
	/** A window over it, or the app out of sight. */
	| {type: 'pause'}
	| {type: 'target'; target: DrillTarget}
	| {type: 'finish'}
	| {type: 'restart'; target: DrillTarget};

export const newCasesRound = (target: DrillTarget): CasesRound => ({
	target,
	solves: [],
	over: false,
	shownAt: null,
	startedAt: null,
	goesOn: false,
});

export function casesRound(round: CasesRound, event: RoundEvent): CasesRound {
	if (event.type === 'restart') return newCasesRound(event.target);
	// A target chosen at its end is for the next one.
	if (round.over) return round;

	const {solves, shownAt, startedAt, goesOn} = round;
	const reached = (target: DrillTarget, done: number) => target !== null && done >= target;
	switch (event.type) {
		case 'shown':
			return {...round, shownAt: goesOn ? event.at : null, startedAt: null, goesOn: false};
		case 'started':
			return {...round, startedAt: event.at};
		case 'solved': {
			const recognitionMs = shownAt === null || startedAt === null ? null : Math.max(0, startedAt - shownAt);
			const solve: CaseSolve = {
				index: solves.length + 1,
				case: event.case,
				recognitionMs,
				executionMs: event.ms,
				totalMs: (recognitionMs ?? 0) + event.ms,
				clean: event.clean,
			};
			const over = reached(round.target, solve.index);
			return {...round, solves: [...solves, solve], over, shownAt: null, startedAt: null, goesOn: true};
		}
		case 'pause':
			return {...round, shownAt: null, goesOn: false};
		case 'target':
			return {...round, target: event.target, over: reached(event.target, solves.length)};
		case 'finish':
			return {...round, over: true};
	}
}

/** The big time and the two under it. Until the next case is begun the last one's stand. */
export function casesClocks(round: CasesRound): Record<'total' | 'recognition' | 'execution', DrillClock> {
	const {solves, shownAt, startedAt, goesOn} = round;
	if (startedAt !== null) {
		return {
			total: runs(shownAt ?? startedAt),
			recognition: shownAt === null ? NO_TIME : stands(Math.max(0, startedAt - shownAt)),
			execution: runs(startedAt),
		};
	}
	if (shownAt !== null) return {total: runs(shownAt), recognition: runs(shownAt), execution: NO_TIME};
	const last = solves[solves.length - 1];
	return {
		total: stands(last?.totalMs ?? null),
		recognition: goesOn ? stands(last.recognitionMs) : NO_TIME,
		execution: goesOn ? stands(last.executionMs) : NO_TIME,
	};
}
