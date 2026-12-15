import {puzzleOfBucket} from '../../../shared/cube_puzzle';

/**
 * The year in review (2026-12-15): what a user did in one calendar year, counted in their own
 * time zone. Pure functions over rows the loader fetched, so every rule here is tested without a
 * database. The loader (load.ts) decides which rows come in; this file only counts them.
 */

export interface ReviewSolveRow {
	id: string;
	time: number;
	raw_time: number | null;
	dnf: boolean;
	plus_two: boolean;
	cube_type: string | null;
	scramble_subset: string | null;
	/** Epoch ms. */
	started_at: number;
	trainer_name: string | null;
	is_smart_cube: boolean;
	smart_turn_count: number | null;
}

export interface LocalParts {
	year: number;
	/** 1-12 */
	month: number;
	day: number;
	/** 0-23 */
	hour: number;
	/** 0 Monday ... 6 Sunday */
	weekday: number;
}

export interface EventYearStats {
	event: string;
	count: number;
	best_single: number | null;
	best_ao5: number | null;
	best_ao12: number | null;
	/** Mean of the first and last month with enough solves (MONTH_MIN_SOLVES), same event. */
	first_month: number | null;
	first_month_mean: number | null;
	last_month: number | null;
	last_month_mean: number | null;
	/** Times the single PB of all time fell during the year. */
	pb_singles: number;
	/** Local day (YYYY-MM-DD) of the year's best single. */
	best_single_day: string | null;
	/** The five solves of the best Ao5, in order; -1 is a DNF. */
	best_ao5_solves: number[];
	best_ao5_day: string | null;
	best_ao100: number | null;
	/** Mean of every counted solve of the year. */
	mean: number | null;
	/** Each month's mean (null under MONTH_MIN_SOLVES) and best single, January first. */
	month_means: (number | null)[];
	month_bests: (number | null)[];
	/** Round "sub-X" bars first broken this year, oldest first, at most MAX_MILESTONES. */
	milestones: YearMilestone[];
}

export interface YearMilestone {
	seconds: number;
	day: string;
}

export interface YearStepMean {
	step: string;
	time: number;
}

export interface YearBestSolve {
	event: string;
	time: number;
	day: string | null;
	scramble: string | null;
	cube_type: string | null;
	scramble_subset: string | null;
	is_smart_cube: boolean;
	turns: number | null;
	tps: number | null;
	steps: {step: string; time: number; turns: number}[];
}

export interface TimerYearStats {
	total_solves: number;
	/** Seconds spent solving: every timed solve's time, DNFs included (the cube was in hand). */
	total_seconds: number;
	dnf_count: number;
	active_days: number;
	longest_streak: number;
	busiest_day: string | null;
	busiest_day_count: number;
	months: number[];
	hours: number[];
	weekdays: number[];
	events: EventYearStats[];
	smart_solves: number;
	smart_turns: number;
	best_tps: number | null;
	trainer_solves: number;
	first_solve_day: string | null;
	plus_two_count: number;
	/** Solves per local day of the year, Jan 1 first (365 or 366 entries). */
	day_counts: number[];
	/** The longest sitting: solves no more than SESSION_GAP_MS apart. */
	longest_session_solves: number;
	longest_session_minutes: number;
	/** Mean TPS over the smart solves that count for TPS. */
	avg_tps: number | null;
	/** The top event's best single in full; the loader fills it in from best_solve_id. */
	best_solve: YearBestSolve | null;
	/** CFOP step means of the year's smart solves; the loader fills it in. */
	step_means: YearStepMean[];
	/** Internal: which solve best_solve is. Not part of the API. */
	best_solve_id?: string | null;
}

/** A month counts towards the progress line only with this many solves of the event. */
export const MONTH_MIN_SOLVES = 10;
/** Events listed, most solved first. */
export const MAX_EVENTS = 6;
/** Sub-X bars kept per event, the latest (fastest) ones. */
export const MAX_MILESTONES = 3;
/** Two solves further apart than this belong to different sittings. */
export const SESSION_GAP_MS = 15 * 60 * 1000;
/** A TPS from fewer moves or a shorter solve is a glitch, not a record. */
const TPS_MIN_TURNS = 20;
const TPS_MIN_SECONDS = 3;

/**
 * The fastest a single of each event can be, a little under its world record: anything quicker
 * is a stray tap or a mistyped time, and a 0.13 3x3 "best of the year" reads broken. Such a
 * solve still counts as a solve, but never as a best, an average or a PB. Unlisted events
 * (custom types) get the generic floor.
 */
const SINGLE_FLOOR: Record<string, number> = {
	'333': 2,
	'222': 0.4,
	'444': 14,
	'555': 28,
	'666': 50,
	'777': 80,
	pyram: 0.7,
	skewb: 0.7,
	clock: 1.5,
	minx: 20,
	sq1: 3,
	'333oh': 5,
	'333bf': 10,
	'444bf': 40,
	'555bf': 80,
};
const GENERIC_FLOOR = 0.3;

export function singleFloor(event: string): number {
	return SINGLE_FLOOR[event] ?? GENERIC_FLOOR;
}

/**
 * The event a timer bucket belongs to: a WCA bucket keeps its event (OH is not 3x3), anything
 * else is its physical puzzle, so 333, 333cfop and wca::333 add up to one 3x3.
 */
export function eventOfBucket(cubeType: string | null, subset: string | null): string {
	if (cubeType === 'wca' && subset) return subset;
	return puzzleOfBucket(cubeType, subset) || cubeType || 'other';
}

/**
 * Local calendar parts of an instant in a time zone. Formatting is the slow part, so one
 * formatter is reused and the answer is kept per quarter hour: every zone's offset is a whole
 * number of quarter hours, so a quarter never straddles two local hours.
 */
export function makeLocalParts(timeZone: string): (ms: number) => LocalParts {
	const fmt = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: 'numeric',
		day: 'numeric',
		hour: 'numeric',
		weekday: 'short',
	});
	const WEEKDAYS: Record<string, number> = {Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6};
	const cache = new Map<number, LocalParts>();
	const QUARTER = 15 * 60 * 1000;
	return (ms: number) => {
		const bucket = Math.floor(ms / QUARTER);
		let parts = cache.get(bucket);
		if (!parts) {
			const p: Record<string, string> = {};
			for (const part of fmt.formatToParts(new Date(bucket * QUARTER))) p[part.type] = part.value;
			parts = {
				year: Number(p.year),
				month: Number(p.month),
				day: Number(p.day),
				hour: Number(p.hour) % 24,
				weekday: WEEKDAYS[p.weekday] ?? 0,
			};
			cache.set(bucket, parts);
		}
		return parts;
	};
}

/** A time zone the server knows, else UTC. */
export function safeTimeZone(timeZone: string | null | undefined): string {
	if (!timeZone) return 'UTC';
	try {
		new Intl.DateTimeFormat('en-US', {timeZone});
		return timeZone;
	} catch {
		return 'UTC';
	}
}

function dayKey(p: LocalParts): string {
	return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function dayNumber(key: string): number {
	const [y, m, d] = key.split('-').map(Number);
	return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

/** The longest run of consecutive days in a set of YYYY-MM-DD keys. */
export function longestStreak(days: Iterable<string>): number {
	const nums = [...new Set([...days].map(dayNumber))].sort((a, b) => a - b);
	let best = 0;
	let run = 0;
	for (let i = 0; i < nums.length; i++) {
		run = i > 0 && nums[i] === nums[i - 1] + 1 ? run + 1 : 1;
		if (run > best) best = run;
	}
	return best;
}

/**
 * The best rolling average of `size` solves in order: the best and worst dropped (one each, as
 * the stats trim Ao5 and Ao12), a window with two DNFs is a DNF. Null when no window counts.
 */
export function bestRollingAverage(solves: {time: number; dnf: boolean}[], size: number): number | null {
	return bestRollingWindow(solves, size)?.mean ?? null;
}

/** As bestRollingAverage, with where the best window starts. */
export function bestRollingWindow(solves: {time: number; dnf: boolean}[], size: number): {mean: number; start: number} | null {
	if (solves.length < size) return null;
	let best: {mean: number; start: number} | null = null;
	for (let i = 0; i + size <= solves.length; i++) {
		const values = solves.slice(i, i + size).map((s) => (s.dnf ? Infinity : s.time));
		values.sort((a, b) => a - b);
		const kept = values.slice(1, size - 1);
		if (kept.some((v) => v === Infinity)) continue;
		const mean = kept.reduce((a, v) => a + v, 0) / kept.length;
		if (best === null || mean < best.mean) best = {mean, start: i};
	}
	return best;
}

/** The step of the round-bar grid at a time: every second under 20, 5 s to a minute, 10 s to three, 30 s after. */
function milestoneStep(seconds: number): number {
	if (seconds < 20) return 1;
	if (seconds < 60) return 5;
	if (seconds < 180) return 10;
	return 30;
}

/** The lowest round bar a time is under: 9.8 is "sub-10", 23.4 "sub-25", 95 "sub-100". */
export function subBar(seconds: number): number {
	const step = milestoneStep(seconds);
	return (Math.floor(seconds / step) + 1) * step;
}

interface EventSolve {
	id: string;
	time: number;
	dnf: boolean;
	month: number;
	day: string;
}

function eventStats(event: string, solves: EventSolve[], priorBest: number | null): EventYearStats & {best_id: string | null} {
	let best: EventSolve | null = null;
	let running = priorBest;
	let pbSingles = 0;
	const milestones: YearMilestone[] = [];
	const monthSums = new Map<number, {sum: number; n: number}>();
	const monthBests: (number | null)[] = new Array(12).fill(null);
	let sum = 0;
	let counted = 0;
	for (const s of solves) {
		if (s.dnf) continue;
		sum += s.time;
		counted++;
		if (best === null || s.time < best.time) best = s;
		if (running === null) running = s.time;
		else if (s.time < running) {
			if (subBar(s.time) < subBar(running)) milestones.push({seconds: subBar(s.time), day: s.day});
			running = s.time;
			pbSingles++;
		}
		const m = monthSums.get(s.month) || {sum: 0, n: 0};
		m.sum += s.time;
		m.n++;
		monthSums.set(s.month, m);
		const mb = monthBests[s.month - 1];
		if (mb === null || s.time < mb) monthBests[s.month - 1] = s.time;
	}
	const monthMeans: (number | null)[] = new Array(12).fill(null);
	for (const [month, m] of monthSums) if (m.n >= MONTH_MIN_SOLVES) monthMeans[month - 1] = m.sum / m.n;
	const months = [...monthSums.entries()].filter(([, m]) => m.n >= MONTH_MIN_SOLVES).sort((a, b) => a[0] - b[0]);
	const first = months[0];
	const last = months.length > 1 ? months[months.length - 1] : null;
	const ao5 = bestRollingWindow(solves, 5);
	const ao5Solves = ao5 ? solves.slice(ao5.start, ao5.start + 5) : [];
	return {
		event,
		count: solves.length,
		best_single: best ? best.time : null,
		best_ao5: ao5 ? ao5.mean : null,
		best_ao12: bestRollingAverage(solves, 12),
		first_month: first ? first[0] : null,
		first_month_mean: first ? first[1].sum / first[1].n : null,
		last_month: last ? last[0] : null,
		last_month_mean: last ? last[1].sum / last[1].n : null,
		pb_singles: pbSingles,
		best_single_day: best ? best.day : null,
		best_ao5_solves: ao5Solves.map((s) => (s.dnf ? -1 : s.time)),
		best_ao5_day: ao5Solves.length ? ao5Solves[ao5Solves.length - 1].day : null,
		best_ao100: bestRollingAverage(solves, 100),
		mean: counted ? sum / counted : null,
		month_means: monthMeans,
		month_bests: monthBests,
		milestones: milestones.slice(-MAX_MILESTONES),
		best_id: best ? best.id : null,
	};
}

/**
 * The timer's year. `solves` may hold rows a little outside the year (the loader widens the
 * window by a day for time zones); only those whose local year matches are counted.
 * `priorBests`: each event's best single before the year, so a PB counts only when it beat
 * everything before it.
 */
export function computeTimerYear(
	year: number,
	timeZone: string,
	solves: ReviewSolveRow[],
	priorBests: Map<string, number>
): TimerYearStats | null {
	const local = makeLocalParts(timeZone);
	const months = new Array(12).fill(0);
	const hours = new Array(24).fill(0);
	const weekdays = new Array(7).fill(0);
	const dayCounts = new Map<string, number>();
	const byEvent = new Map<string, EventSolve[]>();
	const eventCounts = new Map<string, number>();
	let total = 0;
	let seconds = 0;
	let dnfs = 0;
	let smartSolves = 0;
	let smartTurns = 0;
	let bestTps: number | null = null;
	let trainer = 0;
	let plusTwos = 0;
	let tpsSum = 0;
	let tpsCount = 0;
	let session = {first: 0, last: 0, n: 0};
	let longestSession = {n: 0, ms: 0};

	const ordered = [...solves].sort((a, b) => a.started_at - b.started_at);
	for (const s of ordered) {
		const p = local(s.started_at);
		if (p.year !== year) continue;
		if (s.trainer_name) {
			trainer++;
			continue;
		}
		total++;
		seconds += s.time > 0 ? s.time : 0;
		if (s.dnf) dnfs++;
		if (s.plus_two) plusTwos++;
		if (session.n && s.started_at - session.last <= SESSION_GAP_MS) {
			session.last = s.started_at;
			session.n++;
		} else session = {first: s.started_at, last: s.started_at, n: 1};
		if (session.n > longestSession.n) {
			longestSession = {n: session.n, ms: session.last - session.first + Math.max(0, s.time) * 1000};
		}
		months[p.month - 1]++;
		hours[p.hour]++;
		weekdays[p.weekday]++;
		const key = dayKey(p);
		dayCounts.set(key, (dayCounts.get(key) || 0) + 1);
		const event = eventOfBucket(s.cube_type, s.scramble_subset);
		const list = byEvent.get(event) || [];
		if (s.dnf || s.time >= singleFloor(event)) list.push({id: s.id, time: s.time, dnf: s.dnf, month: p.month, day: key});
		byEvent.set(event, list);
		eventCounts.set(event, (eventCounts.get(event) || 0) + 1);
		if (s.is_smart_cube) {
			smartSolves++;
			const turns = s.smart_turn_count || 0;
			smartTurns += turns;
			const raw = s.raw_time || s.time;
			if (!s.dnf && turns >= TPS_MIN_TURNS && raw >= TPS_MIN_SECONDS) {
				const tps = turns / raw;
				if (bestTps === null || tps > bestTps) bestTps = tps;
				tpsSum += tps;
				tpsCount++;
			}
		}
	}

	if (total === 0 && trainer === 0) return null;

	let busiestDay: string | null = null;
	let busiestCount = 0;
	for (const [day, n] of dayCounts) {
		if (n > busiestCount || (n === busiestCount && busiestDay && day < busiestDay)) {
			busiestDay = day;
			busiestCount = n;
		}
	}

	const listed = [...eventCounts.entries()]
		.sort((a, b) => b[1] - a[1])
		.slice(0, MAX_EVENTS)
		.map(([event, count]) => ({...eventStats(event, byEvent.get(event) || [], priorBests.get(event) ?? null), count}));
	const bestSolveId = listed[0]?.best_id ?? null;
	const events: EventYearStats[] = listed.map(({best_id, ...e}) => e);

	const yearStart = dayNumber(`${year}-01-01`);
	const dayCountList = new Array(dayNumber(`${year + 1}-01-01`) - yearStart).fill(0);
	for (const [day, n] of dayCounts) dayCountList[dayNumber(day) - yearStart] = n;

	return {
		total_solves: total,
		total_seconds: Math.round(seconds),
		dnf_count: dnfs,
		active_days: dayCounts.size,
		longest_streak: longestStreak(dayCounts.keys()),
		busiest_day: busiestDay,
		busiest_day_count: busiestCount,
		months,
		hours,
		weekdays,
		events,
		smart_solves: smartSolves,
		smart_turns: smartTurns,
		best_tps: bestTps,
		trainer_solves: trainer,
		first_solve_day: dayCounts.size ? [...dayCounts.keys()].sort()[0] : null,
		plus_two_count: plusTwos,
		day_counts: dayCountList,
		longest_session_solves: longestSession.n,
		longest_session_minutes: Math.round(longestSession.ms / 60000),
		avg_tps: tpsCount ? tpsSum / tpsCount : null,
		best_solve: null,
		step_means: [],
		best_solve_id: bestSolveId,
	};
}

/** Best single before the year, per event, from per-bucket minimums. */
export function priorBestsByEvent(rows: {cube_type: string | null; scramble_subset: string | null; best: number | null}[]): Map<string, number> {
	const out = new Map<string, number>();
	for (const r of rows) {
		const event = eventOfBucket(r.cube_type, r.scramble_subset);
		if (r.best == null || r.best < singleFloor(event)) continue;
		const prev = out.get(event);
		if (prev === undefined || r.best < prev) out.set(event, r.best);
	}
	return out;
}

/** "Top X%" among everyone who solved this year: share of solvers with more solves, plus you. */
export function topPercent(sortedCounts: number[], mine: number): number | null {
	if (!sortedCounts.length || mine <= 0) return null;
	// First index with a count above mine (counts ascending).
	let lo = 0;
	let hi = sortedCounts.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (sortedCounts[mid] > mine) hi = mid;
		else lo = mid + 1;
	}
	const above = sortedCounts.length - lo;
	return Math.max(1, Math.ceil(((above + 1) / sortedCounts.length) * 100));
}

// ---------------------------------------------------------------------------------------------
// Competitions

export interface FederationYearStats {
	competitions: number;
	solves: number;
	gold: number;
	silver: number;
	bronze: number;
	/** National (or higher) records set during the year. */
	records: number;
	/** Events where the year brought a better single or average than any year before. */
	pb_events: number;
	/** No competition before this year: the year of the first one. */
	first_year: boolean;
	/** The year's competitions, newest first. */
	names: string[];
	/** The same competitions with what each brought, newest first. */
	comps: YearCompetition[];
	/** Each event's best result of the year, in the WCA event order. */
	events: YearCompEvent[];
}

export interface YearCompetition {
	name: string;
	/** YYYY-MM-DD, the first day. */
	date: string;
	gold: number;
	silver: number;
	bronze: number;
	/** Events where this competition beat every result before it. */
	pbs: number;
	records: number;
}

export interface YearCompEvent {
	event: string;
	/** As the federation shows it ("9.87", "1:02.34", "28" moves); null when none counted. */
	single: string | null;
	average: string | null;
	/** Best place in a final, null without one. */
	final_pos: number | null;
}

/** Events in the order the WCA lists them; anything else after. */
const EVENT_ORDER = ['333', '222', '444', '555', '666', '777', '333bf', '333fm', '333oh', 'clock', 'minx', 'pyram', 'skewb', 'sq1', '444bf', '555bf', '333mbf'];

function eventRank(event: string): number {
	const i = EVENT_ORDER.indexOf(event);
	return i === -1 ? EVENT_ORDER.length : i;
}

function byEventOrder(a: {event: string}, b: {event: string}): number {
	return eventRank(a.event) - eventRank(b.event) || a.event.localeCompare(b.event);
}

/** Centiseconds as a clock reads them: 987 -> "9.87", 6234 -> "1:02.34". */
function centisText(cs: number): string {
	const minutes = Math.floor(cs / 6000);
	const rest = (cs % 6000) / 100;
	return minutes > 0 ? `${minutes}:${rest.toFixed(2).padStart(5, '0')}` : rest.toFixed(2);
}

/** A WCA result value as the WCA shows it; null for nothing counted (0, DNF, DNS). */
export function wcaResultText(value: number, event: string, average: boolean): string | null {
	if (!(value > 0)) return null;
	if (event === '333fm') return average ? (value / 100).toFixed(2) : String(value);
	if (event === '333mbf') {
		// 0DDTTTTTMM: 99 - DD = solved - missed, TTTTT seconds, MM missed.
		const missed = value % 100;
		const seconds = Math.floor(value / 100) % 100000;
		const solved = 99 - Math.floor(value / 10000000) + missed;
		const m = Math.floor(seconds / 60);
		return `${solved}/${solved + missed} ${m}:${String(seconds % 60).padStart(2, '0')}`;
	}
	return centisText(value);
}

/** A ZKT result text in seconds; null for DNF, DNS or nothing. */
export function zktSeconds(text: string | null | undefined): number | null {
	const t = (text || '').trim();
	if (!/^\d/.test(t)) return null;
	const parts = t.split(':').map(Number);
	const value = parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0];
	return Number.isFinite(value) && value > 0 ? value : null;
}

export interface WcaResultRow {
	competition_id: string;
	competition_name: string;
	competition_date: string;
	event_id: string;
	round_type_id: string;
	pos: number;
	best: number;
	average: number;
	attempts: number[];
	regional_single_record?: string | null;
	regional_average_record?: string | null;
}

const WCA_FINAL_ROUNDS = new Set(['f', 'c']);

function bestOf(values: number[]): number | null {
	const ok = values.filter((v) => v > 0);
	return ok.length ? Math.min(...ok) : null;
}

/** The WCA year from a person's whole result history (WCA REST order does not matter). */
export function computeWcaYear(year: number, rows: WcaResultRow[]): FederationYearStats | null {
	const prefix = `${year}-`;
	const inYear = rows.filter((r) => r.competition_date?.startsWith(prefix));
	if (!inYear.length) return null;
	const before = rows.filter((r) => r.competition_date && r.competition_date < prefix);

	// The bar each event's single and average had to beat, raised competition by competition.
	const bars = new Map<string, {single: number | null; average: number | null}>();
	for (const r of before) {
		const bar = bars.get(r.event_id) || {single: null, average: null};
		if (r.best > 0 && (bar.single === null || r.best < bar.single)) bar.single = r.best;
		if (r.average > 0 && (bar.average === null || r.average < bar.average)) bar.average = r.average;
		bars.set(r.event_id, bar);
	}

	const byComp = new Map<string, WcaResultRow[]>();
	for (const r of inYear) byComp.set(r.competition_id, [...(byComp.get(r.competition_id) || []), r]);
	const comps: YearCompetition[] = [];
	const pbEvents = new Set<string>();
	let solves = 0;
	const ordered = [...byComp.values()].sort((a, b) => a[0].competition_date.localeCompare(b[0].competition_date));
	for (const results of ordered) {
		const comp: YearCompetition = {
			name: results[0].competition_name,
			date: results[0].competition_date,
			gold: 0,
			silver: 0,
			bronze: 0,
			pbs: 0,
			records: 0,
		};
		const compBest = new Map<string, {single: number | null; average: number | null}>();
		for (const r of results) {
			solves += (r.attempts || []).filter((a) => a > 0 || a === -1).length;
			if (WCA_FINAL_ROUNDS.has(r.round_type_id) && r.best > 0) {
				if (r.pos === 1) comp.gold++;
				else if (r.pos === 2) comp.silver++;
				else if (r.pos === 3) comp.bronze++;
			}
			if (r.regional_single_record) comp.records++;
			if (r.regional_average_record) comp.records++;
			const cb = compBest.get(r.event_id) || {single: null, average: null};
			if (r.best > 0 && (cb.single === null || r.best < cb.single)) cb.single = r.best;
			if (r.average > 0 && (cb.average === null || r.average < cb.average)) cb.average = r.average;
			compBest.set(r.event_id, cb);
		}
		for (const [event, cb] of compBest) {
			const bar = bars.get(event) || {single: null, average: null};
			const single = cb.single !== null && (bar.single === null || cb.single < bar.single);
			const average = cb.average !== null && (bar.average === null || cb.average < bar.average);
			if (single || average) {
				comp.pbs++;
				pbEvents.add(event);
			}
			if (single) bar.single = cb.single;
			if (average) bar.average = cb.average;
			bars.set(event, bar);
		}
		comps.push(comp);
	}

	const events: YearCompEvent[] = [...new Set(inYear.map((r) => r.event_id))]
		.map((event) => {
			const now = inYear.filter((r) => r.event_id === event);
			const single = bestOf(now.map((r) => r.best));
			const average = bestOf(now.map((r) => r.average));
			const finals = now.filter((r) => WCA_FINAL_ROUNDS.has(r.round_type_id) && r.best > 0).map((r) => r.pos);
			return {
				event,
				single: single === null ? null : wcaResultText(single, event, false),
				average: average === null ? null : wcaResultText(average, event, true),
				final_pos: finals.length ? Math.min(...finals) : null,
			};
		})
		.sort(byEventOrder);

	const newest = [...comps].reverse();
	const sum = (k: 'gold' | 'silver' | 'bronze' | 'records') => comps.reduce((a, c) => a + c[k], 0);
	return {
		competitions: comps.length,
		solves,
		gold: sum('gold'),
		silver: sum('silver'),
		bronze: sum('bronze'),
		records: sum('records'),
		pb_events: pbEvents.size,
		first_year: before.length === 0,
		names: newest.map((c) => c.name),
		comps: newest,
		events,
	};
}

export interface ZktResultRow {
	competitionId: string;
	competitionName: string;
	date: string;
	isFinal?: boolean | null;
	ranking?: number | null;
	single?: string | null;
	average?: string | null;
	podium?: number | null;
	singleTag?: string | null;
	averageTag?: string | null;
	solves?: {text: string}[];
	chances?: {solves?: {text: string}[]}[] | null;
}

function zktSolveDone(text: string): boolean {
	const t = (text || '').trim().toUpperCase();
	return !!t && t !== 'DNS' && t !== '-';
}

/** The ZKT year from the federation's result history (`/persons/:zktId/results`). */
export function computeZktYear(year: number, events: {eventId?: string; rows: ZktResultRow[]}[]): FederationYearStats | null {
	const prefix = `${year}-`;
	const rows = events.flatMap((e) => (e.rows || []).map((r) => ({...r, eventId: e.eventId || ''})));
	const inYear = rows.filter((r) => r.date?.startsWith(prefix));
	if (!inYear.length) return null;
	const before = rows.filter((r) => r.date && r.date < prefix);

	const byComp = new Map<string, typeof inYear>();
	for (const r of inYear) byComp.set(r.competitionId, [...(byComp.get(r.competitionId) || []), r]);
	const comps: YearCompetition[] = [];
	const pbEvents = new Set<string>();
	let solves = 0;
	for (const results of byComp.values()) {
		const comp: YearCompetition = {
			name: results[0].competitionName,
			date: results[0].date,
			gold: 0,
			silver: 0,
			bronze: 0,
			pbs: 0,
			records: 0,
		};
		const compPbs = new Set<string>();
		for (const r of results) {
			const lists = r.chances?.length ? r.chances.map((c) => c.solves || []) : [r.solves || []];
			for (const list of lists) solves += list.filter((x) => zktSolveDone(x.text)).length;
			if (r.podium === 1) comp.gold++;
			else if (r.podium === 2) comp.silver++;
			else if (r.podium === 3) comp.bronze++;
			for (const tag of [r.singleTag, r.averageTag]) {
				// A record is a PB too; the federation tags it only with the higher of the two.
				if (tag === 'NR') comp.records++;
				if (tag === 'NR' || tag === 'PR') compPbs.add(r.eventId);
			}
		}
		comp.pbs = compPbs.size;
		compPbs.forEach((e) => pbEvents.add(e));
		comps.push(comp);
	}

	const eventsOut: YearCompEvent[] = [...new Set(inYear.map((r) => r.eventId))]
		.map((event) => {
			const now = inYear.filter((r) => r.eventId === event);
			const pick = (key: 'single' | 'average') => {
				let best: {text: string; value: number} | null = null;
				for (const r of now) {
					const value = zktSeconds(r[key]);
					if (value !== null && (best === null || value < best.value)) best = {text: (r[key] || '').trim(), value};
				}
				return best ? best.text : null;
			};
			const finals = now.filter((r) => r.isFinal && r.ranking != null).map((r) => r.ranking as number);
			return {event, single: pick('single'), average: pick('average'), final_pos: finals.length ? Math.min(...finals) : null};
		})
		.sort(byEventOrder);

	const newest = comps.sort((a, b) => b.date.localeCompare(a.date));
	const sum = (k: 'gold' | 'silver' | 'bronze' | 'records') => comps.reduce((a, c) => a + c[k], 0);
	return {
		competitions: comps.length,
		solves,
		gold: sum('gold'),
		silver: sum('silver'),
		bronze: sum('bronze'),
		records: sum('records'),
		pb_events: pbEvents.size,
		first_year: before.length === 0,
		names: newest.map((c) => c.name),
		comps: newest,
		events: eventsOut,
	};
}

// ---------------------------------------------------------------------------------------------
// Online Battle

export interface BattleMatchRow {
	/** Which side the user played. */
	side: 'A' | 'B';
	winner: string | null;
	rated: boolean;
	puzzle: string;
	rating_before: number | null;
	rating_after: number | null;
}

export interface BattleYearStats {
	matches: number;
	wins: number;
	rating: number | null;
	peak_rating: number | null;
	longest_win_streak: number;
	/** The 3x3 rating before the year's first rated match, then after each one (at most RATING_POINTS). */
	rating_points: number[];
}

/** Points kept for the rating line: plenty for a card-sized chart. */
export const RATING_POINTS = 40;

/** Evenly picked points of a list, first and last always kept. */
export function samplePoints(values: number[], max: number): number[] {
	if (values.length <= max) return values;
	const out: number[] = [];
	for (let i = 0; i < max; i++) out.push(values[Math.round((i * (values.length - 1)) / (max - 1))]);
	return out;
}

/** The year's matches in the order they ended; rating and peak come from the rating row. */
export function computeBattleYear(
	matches: BattleMatchRow[],
	rating: {rating: number; peak_rating: number} | null
): BattleYearStats | null {
	if (!matches.length) return null;
	let wins = 0;
	let streak = 0;
	let longest = 0;
	const points: number[] = [];
	for (const m of matches) {
		if (m.winner === m.side) {
			wins++;
			streak++;
			longest = Math.max(longest, streak);
		} else streak = 0;
		if (m.rated && m.puzzle === '333' && m.rating_after != null) {
			if (!points.length && m.rating_before != null) points.push(Math.round(m.rating_before));
			points.push(Math.round(m.rating_after));
		}
	}
	return {
		matches: matches.length,
		wins,
		rating: rating ? Math.round(rating.rating) : null,
		peak_rating: rating ? Math.round(rating.peak_rating) : null,
		longest_win_streak: longest,
		rating_points: samplePoints(points, RATING_POINTS),
	};
}

// ---------------------------------------------------------------------------------------------
// The one word for the year

export type YearPersona =
	| 'competitor'
	| 'marathoner'
	| 'pb_hunter'
	| 'night_owl'
	| 'early_bird'
	| 'weekend'
	| 'smart'
	| 'steady';

/** First rule that holds, in this order: the rarer the trait, the earlier it is checked. */
export function pickPersona(input: {
	timer: TimerYearStats | null;
	competitions: number;
}): YearPersona {
	const t = input.timer;
	if (input.competitions >= 3) return 'competitor';
	if (!t || t.total_solves === 0) return input.competitions > 0 ? 'competitor' : 'steady';
	const share = (n: number) => n / t.total_solves;
	if (t.longest_streak >= 30) return 'marathoner';
	const pbs = t.events.reduce((a, e) => a + e.pb_singles, 0);
	if (pbs >= 10) return 'pb_hunter';
	const night = [22, 23, 0, 1, 2, 3].reduce((a, h) => a + t.hours[h], 0);
	if (t.total_solves >= 50 && share(night) >= 0.35) return 'night_owl';
	const morning = [5, 6, 7, 8, 9].reduce((a, h) => a + t.hours[h], 0);
	if (t.total_solves >= 50 && share(morning) >= 0.3) return 'early_bird';
	if (t.total_solves >= 50 && share(t.weekdays[5] + t.weekdays[6]) >= 0.5) return 'weekend';
	if (share(t.smart_solves) >= 0.5) return 'smart';
	return 'steady';
}
