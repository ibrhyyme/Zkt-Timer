/**
 * What the menu shows from the statistics on this device: the solves of the last seven days, the
 * learning marks, when each category was studied last, and the slowest cases.
 *
 * Statistics are kept per algorithm text (algToId), and cases of different categories can share
 * one. Totals and the slowest list count such an algorithm once. A category's learned numbers count
 * all its cases, but a shared algorithm's solves make only one category "studied": the one whose
 * cases the user solves most (homeCategories).
 */
import type {AlgorithmSubset, CheckedAlgorithm, TrainerSolveRecord} from '../../components/trainer/types';
import {
	getBestTime,
	getLastTimes,
	getLearnedStatus,
	MAX_SOLVES_KEPT,
	rollingAo5,
} from '../../components/trainer/hooks/useAlgorithmData';
import {algToId} from './algorithm_engine';
import {trainerAlgText} from './set_queue';

export interface LibraryCase {
	category: string;
	subset: string;
	name: string;
	algorithm: string;
	algId: string;
}

export interface CategorySummary {
	learned: number;
	learning: number;
	/** Time of the last solve, null when never studied (or only before solves had a time). */
	lastStudied: number | null;
}

export interface SlowCase {
	card: CheckedAlgorithm;
	ao5: number;
}

export interface StudySummary {
	/** Solves per day, today last. */
	days: number[];
	/**
	 * The real number may be higher: an algorithm's kept solves are full and all from these days,
	 * so older ones of the same days may have been dropped. Show the sum as "at least" ("412+").
	 */
	daysAtLeast: boolean;
	learned: number;
	learning: number;
	categories: Record<string, CategorySummary>;
	/** Every slow case, slowest first. */
	slow: SlowCase[];
}

const DAYS = 7;

/** Every case with its statistics key. Expands every algorithm of the library: build it once. */
export function libraryCases(library: Record<string, AlgorithmSubset[]>): LibraryCase[] {
	return Object.entries(library).flatMap(([category, subsets]) =>
		subsets.flatMap(({subset, algorithms}) =>
			algorithms.map(({name, algorithm}) => {
				const text = trainerAlgText(algorithm);
				return {category, subset, name, algorithm: text, algId: algToId(text)};
			})
		)
	);
}

/** A case as a study card. */
export function cardOf({category, subset, name, algorithm, algId}: LibraryCase): CheckedAlgorithm {
	return {category, subset, name, algorithm, bestTime: getBestTime(algId)};
}

/** A case is slow when its Ao5 is above the average of its category's Ao5s. */
export function slowOnes<T extends {ao5: number | null}>(categoryCases: T[]): (T & {ao5: number})[] {
	const timed = categoryCases.filter((c): c is T & {ao5: number} => c.ao5 !== null);
	const mean = timed.reduce((sum, c) => sum + c.ao5, 0) / timed.length;
	return timed.filter((c) => c.ao5 > mean);
}

/**
 * The category each solved algorithm was most likely studied in. More solved cases speak for a
 * category, and so does a larger share of it: someone who solves PLL also has solves in two VHLS
 * cases, and someone who solves the whole of 2-Look PLL has solves in six of PLL's 21.
 */
function homeCategories(cases: LibraryCase[], solved: Set<string>): Map<string, string> {
	const counts: Record<string, {solved: number; total: number}> = {};
	for (const {category, algId} of cases) {
		const count = (counts[category] ??= {solved: 0, total: 0});
		count.total++;
		if (solved.has(algId)) count.solved++;
	}
	const weight = (category: string) => counts[category].solved ** 2 / counts[category].total;
	const homes = new Map<string, string>();
	for (const {category, algId} of cases) {
		if (!solved.has(algId)) continue;
		const home = homes.get(algId);
		if (home === undefined || weight(category) > weight(home)) homes.set(algId, category);
	}
	return homes;
}

function readRecords(algId: string): TrainerSolveRecord[] {
	try {
		return getLastTimes(algId);
	} catch {
		// One unreadable record must not take the menu down.
		return [];
	}
}

/** Local midnights of the last seven days, today last. */
function dayStarts(now: number): number[] {
	const today = new Date(now);
	return Array.from({length: DAYS}, (_, i) =>
		new Date(today.getFullYear(), today.getMonth(), today.getDate() - (DAYS - 1 - i)).getTime()
	);
}

export function studySummary(cases: LibraryCase[], now: number): StudySummary {
	const starts = dayStarts(now);
	const summary: StudySummary = {
		days: starts.map(() => 0),
		daysAtLeast: false,
		learned: 0,
		learning: 0,
		categories: {},
		slow: [],
	};

	const seen = new Map<string, {status: number; last: number | null; ao5: number | null}>();
	const solved = new Set<string>();
	const byCategory = new Map<string, {info: LibraryCase; ao5: number | null}[]>();
	for (const info of cases) {
		let stats = seen.get(info.algId);
		if (!stats) {
			const records = readRecords(info.algId);
			if (records.length) solved.add(info.algId);
			const times = records.flatMap((record) => record.ts ?? []);
			for (const ts of times) {
				const day = starts.filter((start) => start <= ts).length - 1;
				if (day >= 0) summary.days[day]++;
			}
			if (records.length >= MAX_SOLVES_KEPT && (records[0].ts ?? 0) >= starts[0]) summary.daysAtLeast = true;
			stats = {
				status: getLearnedStatus(info.algId),
				last: times.length ? Math.max(...times) : null,
				ao5: rollingAo5(records, records.length - 1),
			};
			if (stats.status === 2) summary.learned++;
			if (stats.status === 1) summary.learning++;
			seen.set(info.algId, stats);
		}

		const category = (summary.categories[info.category] ??= {learned: 0, learning: 0, lastStudied: null});
		if (stats.status === 2) category.learned++;
		if (stats.status === 1) category.learning++;

		if (!byCategory.has(info.category)) byCategory.set(info.category, []);
		byCategory.get(info.category)!.push({info, ao5: stats.ao5});
	}

	const homes = homeCategories(cases, solved);
	for (const [algId, name] of homes) {
		const {last} = seen.get(algId)!;
		const category = summary.categories[name];
		if (last !== null) category.lastStudied = Math.max(category.lastStudied ?? 0, last);
	}

	const slow = [...byCategory.values()].flatMap(slowOnes).sort((a, b) => b.ao5 - a.ao5);
	const listed = new Set<string>();
	for (const {info, ao5} of slow) {
		if (homes.get(info.algId) !== info.category || listed.has(info.algId)) continue;
		listed.add(info.algId);
		summary.slow.push({card: cardOf(info), ao5});
	}
	return summary;
}
