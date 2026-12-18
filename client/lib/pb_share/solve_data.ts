/**
 * What a solve's own record adds to the share card (owner, 2026-12-06: "çözümün verisinde olan
 * şeyler"): the cube it was solved on, a smart cube's move count and TPS, and its phases.
 * Pure functions over the solves, so an average with smart and plain solves mixed is decided in
 * one tested place.
 */

import { solveStepRows } from '../../db/solves/stats/step_rows';

interface StepLike {
	step_name?: string | null;
	parent_name?: string | null;
	step_index?: number | null;
	total_time?: number | null;
	turn_count?: number | null;
	skipped?: boolean | null;
}

export interface SolveLike {
	dnf?: boolean | null;
	raw_time?: number | null;
	cube_id?: string | null;
	is_smart_cube?: boolean | null;
	smart_turn_count?: number | null;
	solve_method_steps?: StepLike[] | null;
	/** The light form an older solve keeps on the device (step_rows.ts). */
	step_summary?: string | null;
}

/** The cube every solve was stamped with; null when any differs or has none. */
export function sharedCubeId(solves: SolveLike[]): string | null {
	const first = solves[0]?.cube_id;
	if (!first) return null;
	return solves.every((s) => s.cube_id === first) ? first : null;
}

export interface SmartStats {
	/** Moves of one solve, or the mean over the smart solves of an average, rounded. */
	turns: number;
	/** All their moves over all their time (before penalties), so a long solve weighs more. */
	tps: number;
	/** The solves the numbers come from, out of `total`: fewer when smart and plain are mixed. */
	smartCount: number;
	total: number;
}

/**
 * A smart solve's moves: smart_turn_count, else the sum of its steps' moves (synced rows can
 * carry the steps without the count; PhaseAnalysis reads them the same way). The steps summed
 * are the leaves: a parent's own count would add its children's twice.
 */
export function solveTurns(s: SolveLike): number {
	if ((s.smart_turn_count || 0) > 0) return s.smart_turn_count as number;
	const steps = solveStepRows<StepLike>(s).filter((x) => x.step_name !== 'inspection' && x.step_name !== 'full');
	const parents = new Set(steps.map((x) => x.parent_name).filter(Boolean));
	return steps.filter((x) => !parents.has(x.step_name)).reduce((a, x) => a + Math.max(0, x.turn_count || 0), 0);
}

function hasSmartCount(s: SolveLike): boolean {
	return !!s.is_smart_cube && !s.dnf && solveTurns(s) > 0 && (s.raw_time || 0) > 0;
}

/**
 * Moves and TPS from the solves that carry them: a smart cube solve that finished (a DNF's
 * moves describe an unsolved cube). Null when none does, so a plain average shows nothing.
 */
export function smartStats(solves: SolveLike[]): SmartStats | null {
	const smart = solves.filter(hasSmartCount);
	if (!smart.length) return null;
	const turns = smart.reduce((a, s) => a + solveTurns(s), 0);
	const seconds = smart.reduce((a, s) => a + (s.raw_time || 0), 0);
	return {
		turns: Math.round(turns / smart.length),
		tps: turns / seconds,
		smartCount: smart.length,
		total: solves.length,
	};
}

export interface CardPhase {
	/** step_name of the phase: cross, f2l, oll, pll, fb... */
	key: string;
	time: number;
	/** Nothing to do in it (an OLL or PLL skip): worth showing, not a zero to hide. */
	skipped: boolean;
	/** Its moves (an average's: the mean, rounded); null when the steps carry no count. */
	turns: number | null;
	/** A single's own top step, for the case it recognized (OLL 23, N-Perm). */
	step?: StepLike;
	/** Solves averaged into it (1 for a single). */
	count?: number;
}

/**
 * A smart solve's phases in solve order: each top step, its time the sum of its sub-steps when
 * it has them (F2L is its four pairs) or its own otherwise. Fewer than two phases is no
 * breakdown, and an empty list is returned.
 */
export function solvePhases(steps: StepLike[] | null | undefined): CardPhase[] {
	const list = [...(steps || [])]
		.filter((s) => s.step_name && s.step_name !== 'inspection' && s.step_name !== 'full')
		.sort((a, b) => (a.step_index ?? 0) - (b.step_index ?? 0));
	const order: string[] = [];
	const own = new Map<string, number>();
	const children = new Map<string, number>();
	const ownTurns = new Map<string, number | null>();
	const childTurns = new Map<string, number | null>();
	const tops = new Map<string, StepLike>();
	const skipped = new Map<string, boolean>();
	const addTurns = (map: Map<string, number | null>, key: string, n: number | null | undefined) => {
		const prev = map.has(key) ? map.get(key) : 0;
		map.set(key, n == null || prev == null ? null : prev + n);
	};
	for (const s of list) {
		const key = s.parent_name || (s.step_name as string);
		if (!order.includes(key)) order.push(key);
		const time = Math.max(0, s.total_time || 0);
		if (s.parent_name) {
			children.set(key, (children.get(key) || 0) + time);
			addTurns(childTurns, key, s.turn_count);
		} else {
			own.set(key, time);
			ownTurns.set(key, s.turn_count ?? null);
			tops.set(key, s);
		}
		skipped.set(key, (skipped.get(key) ?? true) && !!s.skipped);
	}
	const phases: CardPhase[] = order.map((key) => {
		const time = children.has(key) ? children.get(key) : own.get(key) || 0;
		const turns = childTurns.has(key) ? childTurns.get(key) : ownTurns.get(key) ?? null;
		const phase: CardPhase = { key, time, skipped: !!skipped.get(key) && time === 0, turns };
		if (tops.has(key)) phase.step = tops.get(key);
		return phase;
	});
	return phases.length >= 2 ? phases : [];
}

/**
 * The phases of an average: each phase's mean over the smart solves that have a breakdown. A
 * session can mix methods; the step list most solves share is the one averaged, the rest are
 * left out rather than lined up against the wrong phases.
 */
export function averagePhases(solves: SolveLike[]): { phases: CardPhase[]; count: number } | null {
	const breakdowns = solves
		.filter((s) => s.is_smart_cube && !s.dnf)
		.map((s) => solvePhases(solveStepRows<StepLike>(s)))
		.filter((p) => p.length);
	if (!breakdowns.length) return null;
	const bySignature = new Map<string, CardPhase[][]>();
	for (const p of breakdowns) {
		const sig = p.map((x) => x.key).join(',');
		bySignature.set(sig, [...(bySignature.get(sig) || []), p]);
	}
	const group = [...bySignature.values()].sort((a, b) => b.length - a.length)[0];
	const phases = group[0].map((phase, i) => {
		const time = group.reduce((a, p) => a + p[i].time, 0) / group.length;
		const counts = group.map((p) => p[i].turns);
		const turns = counts.every((n) => n != null) ? Math.round(counts.reduce((a, n) => a + n, 0) / group.length) : null;
		return { key: phase.key, time, skipped: group.every((p) => p[i].skipped), turns, count: group.length };
	});
	return { phases, count: group.length };
}

/** Short names that fit a column of the card; anything else keeps its step name. */
const PHASE_LABELS: Record<string, string> = {
	cross: 'Cross',
	f2l: 'F2L',
	oll: 'OLL',
	pll: 'PLL',
	eo: 'EO',
	cp: 'CP',
	fb: 'FB',
	sb: 'SB',
	cmll: 'CMLL',
	lse: 'LSE',
	eoline: 'EOLine',
	block_1: 'Block 1',
	block_2: 'Block 2',
	ll: 'LL',
};

export function phaseLabel(key: string): string {
	return PHASE_LABELS[key] || key.toUpperCase();
}
