/**
 * Attack: every case of a category once, in one time. The clock starts with the first turn of the attempt and
 * ends with its last one, and nothing stops it in between: not a passed case, a window or a lost cube.
 *
 * As in an endless practice (cases_round.ts) the case is followed by the study screen's cube, which tells here
 * what becomes of it, and the trainer's own queue deals the next one. A pure reducer without React, all
 * times in milliseconds of `Date.now()`.
 */
import type {CaseEvent} from './cases_round';
import {runs, stands} from './drill_base';
import type {DrillCase, DrillClock} from './types';

export interface AttackRound {
	/** Cases to do, 0 until they are read. */
	count: number;
	/** In the order they came. `ms`: from the end of the one before to its own, null for a passed one. */
	cases: {case: DrillCase; ms: number | null}[];
	/** The first turn of the attempt, of the case on the cube, and the end of the case before it. */
	startedAt: number | null;
	caseAt: number | null;
	lastAt: number | null;
}

type AttackEvent =
	| CaseEvent
	| {type: 'pass'; case: DrillCase; at: number}
	/** A new attempt. */
	| {type: 'deal'; count: number};

export const newAttack = (count = 0): AttackRound => ({count, cases: [], startedAt: null, caseAt: null, lastAt: null});

export const attackOver = ({count, cases}: AttackRound) => count > 0 && cases.length >= count;

export function attackRound(round: AttackRound, event: AttackEvent): AttackRound {
	if (event.type === 'deal') return newAttack(event.count);
	if (attackOver(round)) return round;

	const {cases, startedAt, caseAt, lastAt} = round;
	switch (event.type) {
		case 'shown':
			return round;
		case 'started':
			// Begun again it goes on; turns before it can turn out to belong to it.
			return {...round, startedAt: Math.min(startedAt ?? event.at, event.at), caseAt: event.at};
		case 'solved': {
			const begun = caseAt ?? lastAt ?? 0;
			const end = begun + event.ms;
			const from = lastAt ?? startedAt ?? begun;
			return {...round, cases: [...cases, {case: event.case, ms: Math.max(0, end - from)}], caseAt: null, lastAt: end};
		}
		case 'pass':
			return {
				...round,
				cases: [...cases, {case: event.case, ms: null}],
				caseAt: null,
				// Passed before the first turn: nothing runs yet.
				lastAt: startedAt === null ? null : event.at,
			};
	}
}

/** The big time. */
export function attackClock(round: AttackRound): DrillClock {
	if (attackOver(round)) return stands(attackResult(round).ms);
	return round.startedAt === null ? stands(null) : runs(round.startedAt);
}

export interface AttackResult {
	/** To the hundredth, as it is shown and compared. Null when every case was passed. */
	ms: number | null;
	solved: number;
	passed: DrillCase[];
	/** Up to three, the longest first. */
	slowest: {case: DrillCase; ms: number}[];
}

const SLOWEST = 3;

export function attackResult({cases, startedAt, lastAt}: AttackRound): AttackResult {
	const solved = cases.flatMap(({case: done, ms}) => (ms === null ? [] : [{case: done, ms}]));
	return {
		ms: solved.length === 0 || startedAt === null || lastAt === null ? null : Math.floor((lastAt - startedAt) / 10) * 10,
		solved: solved.length,
		passed: cases.filter(({ms}) => ms === null).map(({case: passed}) => passed),
		slowest: solved.sort((a, b) => b.ms - a.ms).slice(0, SLOWEST),
	};
}
