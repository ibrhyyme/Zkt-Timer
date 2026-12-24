import {useState, useCallback, useEffect} from 'react';
import {useTrainerDb} from '../../../util/hooks/useTrainerDb';
import {emitEvent} from '../../../util/event_handler';
import {algToId, expandNotation} from '../../../util/trainer/algorithm_engine';
// The selector and the set queue share one stored-text to trained-text transform (B-10).
import {trainerAlgText} from '../../../util/trainer/set_queue';
import {migrateAlgIdsOnce} from '../../../util/trainer/migrate_alg_ids';
import {fetchLibraryCategory, fetchLibraryMains, isLibraryComplete} from '../../../util/trainer/trainer_library';
import {recordLearnedChange} from '../../../util/trainer/learned_sync';
import {getMe} from '../../store';
import type {AlgorithmEntry, AlgorithmSubset, LearnedStatus, TrainerSolveRecord} from '../types';

const STORAGE_KEY = 'trainer_savedAlgorithms';
const PREFIX = 'trainer_';

/**
 * The library's main algorithm and setup per case (no alternatives). For a case's alternatives
 * use fetchLibraryCategory (client/util/trainer/trainer_library.ts).
 */
export function fetchDefaultAlgs(): Promise<Record<string, AlgorithmSubset[]>> {
	return fetchLibraryMains();
}

export {fetchLibraryCategory};

function getSavedAlgorithms(): Record<string, AlgorithmSubset[]> {
	try {
		return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
	} catch {
		return {};
	}
}

/**
 * This device's algorithm text per case, keyed `category::name`, as written (not expanded).
 * The set picker's default variant (trainer-sets 5.4): the algorithm the user already runs.
 */
export function readSavedAlgorithmTexts(): Map<string, string> {
	const out = new Map<string, string>();
	const saved = getSavedAlgorithms();
	for (const category of Object.keys(saved)) {
		const subsets = saved[category];
		if (!Array.isArray(subsets)) continue;
		for (const sub of subsets) {
			for (const alg of sub?.algorithms || []) {
				if (alg?.name && typeof alg.algorithm === 'string') out.set(`${category}::${alg.name}`, alg.algorithm);
			}
		}
	}
	return out;
}

function setSavedAlgorithms(data: Record<string, AlgorithmSubset[]>) {
	localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
	emitEvent('trainerDbUpdatedEvent');
}

/**
 * Initialize localStorage with default algorithms if empty.
 * Merges any missing categories from defaults into saved data.
 */
export async function initializeDefaultAlgorithms() {
	const defaultAlgs = await fetchDefaultAlgs();
	// Once per device: stats of texts whose key changed with the expandNotation fix (B-1). The
	// old texts are library mains or sit in the saved copy, so the mains are enough here.
	migrateAlgIdsOnce(defaultAlgs);
	const existing = localStorage.getItem(STORAGE_KEY);
	if (!existing) {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(defaultAlgs));
		return;
	}

	const saved = JSON.parse(existing) as Record<string, AlgorithmSubset[]>;
	let changed = false;

	// Add new categories
	for (const category of Object.keys(defaultAlgs)) {
		if (!saved[category]) {
			saved[category] = defaultAlgs[category];
			changed = true;
		}
	}

	// Clean up categories removed from defaults. Only against the server's library: the public
	// fallback (offline, first native launch) lacks the newer categories.
	if (isLibraryComplete()) {
		for (const category of Object.keys(saved)) {
			if (!defaultAlgs[category]) {
				delete saved[category];
				changed = true;
			}
		}
	}

	if (changed) {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
	}
}

// --- Per-algorithm localStorage helpers ---

export function getBestTime(algId: string): number | null {
	const val = localStorage.getItem(PREFIX + 'Best-' + algId);
	if (!val) return null;
	const num = Number(val);
	if (num < 100) return null; // Corrupted data (impossible time), ignore
	return num;
}

export function setBestTime(algId: string, time: number) {
	localStorage.setItem(PREFIX + 'Best-' + algId, String(time));
	emitEvent('trainerDbUpdatedEvent');
}

export function getLastTimes(algId: string): TrainerSolveRecord[] {
	const raw = localStorage.getItem(PREFIX + 'LastTimes-' + algId);
	if (!raw) return [];
	// Old format: "338,293,338" — auto-migrate
	if (!raw.startsWith('[')) {
		const records: TrainerSolveRecord[] = raw.split(',').map((n) => ({t: Number(n.trim())}));
		localStorage.setItem(PREFIX + 'LastTimes-' + algId, JSON.stringify(records));
		return records;
	}
	return JSON.parse(raw);
}

function saveRecords(algId: string, records: TrainerSolveRecord[]) {
	localStorage.setItem(PREFIX + 'LastTimes-' + algId, JSON.stringify(records));
}

export function getEffectiveTime(record: TrainerSolveRecord): number | null {
	if (record.dnf) return null;
	return record.t + (record.p2 ? 2000 : 0);
}

function recalculateBest(algId: string) {
	const records = getLastTimes(algId);
	const validTimes = records.filter((r) => !r.dnf).map((r) => r.t + (r.p2 ? 2000 : 0));
	if (validTimes.length === 0) {
		localStorage.removeItem(PREFIX + 'Best-' + algId);
		emitEvent('trainerDbUpdatedEvent');
	} else {
		setBestTime(algId, Math.min(...validTimes));
	}
}

export function addTime(algId: string, time: number, mistakes?: number) {
	const records = getLastTimes(algId);
	const rec: TrainerSolveRecord = {t: time, ts: Date.now()};
	if (mistakes !== undefined && mistakes > 0) rec.mistakes = mistakes;
	records.push(rec);
	const trimmed = records.slice(-100);
	saveRecords(algId, trimmed);
	recalculateBest(algId);
}

export function deleteTrainerSolve(algId: string, index: number) {
	const records = getLastTimes(algId);
	if (index < 0 || index >= records.length) return;
	records.splice(index, 1);
	saveRecords(algId, records);
	recalculateBest(algId);
}

export function toggleTrainerPlusTwo(algId: string, index: number) {
	const records = getLastTimes(algId);
	if (index < 0 || index >= records.length) return;
	records[index].p2 = !records[index].p2;
	if (!records[index].p2) delete records[index].p2;
	saveRecords(algId, records);
	recalculateBest(algId);
}

export function toggleTrainerDnf(algId: string, index: number) {
	const records = getLastTimes(algId);
	if (index < 0 || index >= records.length) return;
	records[index].dnf = !records[index].dnf;
	if (!records[index].dnf) delete records[index].dnf;
	saveRecords(algId, records);
	recalculateBest(algId);
}

export function resetTrainerSeason(algId: string) {
	localStorage.removeItem(PREFIX + 'LastTimes-' + algId);
	localStorage.removeItem(PREFIX + 'Best-' + algId);
	emitEvent('trainerDbUpdatedEvent');
}

export function getLearnedStatus(algId: string): LearnedStatus {
	const val = localStorage.getItem(PREFIX + 'Learned-' + algId);
	if (!val) return 0;
	return Number(val) as LearnedStatus;
}

export function setLearnedStatus(algId: string, status: LearnedStatus) {
	localStorage.setItem(PREFIX + 'Learned-' + algId, String(status));
	// Sent to the account by useLearnedSync, which listens to the event below.
	recordLearnedChange(localStorage, getMe()?.id, algId, status, Date.now());
	emitEvent('trainerDbUpdatedEvent');
}

// --- Fail counter (for queue sort) ---

export function getFailCount(algId: string): number {
	const val = localStorage.getItem(PREFIX + 'FailCount-' + algId);
	if (!val) return 0;
	const num = Number(val);
	return Number.isFinite(num) ? num : 0;
}

export function incrementFailCount(algId: string): void {
	const next = getFailCount(algId) + 1;
	localStorage.setItem(PREFIX + 'FailCount-' + algId, String(next));
	emitEvent('trainerDbUpdatedEvent');
}

export function resetFailCount(algId: string): void {
	localStorage.removeItem(PREFIX + 'FailCount-' + algId);
	emitEvent('trainerDbUpdatedEvent');
}

/**
 * Auto-update Learning State check.
 * If last `threshold` records are all clean (no DNF/+2/mistakes), mark algorithm
 * as "learned" (status=2). If already learned, no-op.
 * Returns: whether it actually updated.
 */
export function checkAutoLearn(algId: string, threshold: number): boolean {
	if (threshold <= 0) return false;
	if (getLearnedStatus(algId) === 2) return false;
	const records = getLastTimes(algId);
	if (records.length < threshold) return false;
	const lastN = records.slice(-threshold);
	const allClean = lastN.every((r) => !r.dnf && !r.p2 && !r.mistakes);
	if (!allClean) return false;
	setLearnedStatus(algId, 2);
	return true;
}

/**
 * Rolling Ao5 at position idx in the records array.
 * Trims best and worst, averages middle 3.
 * Returns null if average contains DNF.
 */
export function rollingAo5(records: TrainerSolveRecord[], idx: number): number | null {
	if (idx < 4) return null;
	const slice = records.slice(idx - 4, idx + 1);
	const effTimes = slice.map((r) => getEffectiveTime(r));
	// If 1+ DNF, average is null
	if (effTimes.some((t) => t === null)) return null;
	const sorted = (effTimes as number[]).sort((a, b) => a - b);
	const trimmed = sorted.slice(1, 4);
	return trimmed.reduce((sum, t) => sum + t, 0) / 3;
}

/**
 * Rolling Ao12 at position idx in the records array.
 * Trims best and worst, averages middle 10.
 * Returns null if 2+ DNF.
 */
export function rollingAo12(records: TrainerSolveRecord[], idx: number): number | null {
	if (idx < 11) return null;
	const slice = records.slice(idx - 11, idx + 1);
	const effTimes = slice.map((r) => getEffectiveTime(r));
	const dnfCount = effTimes.filter((t) => t === null).length;
	if (dnfCount > 1) return null;
	// Count DNF as Infinity (removed as worst during trim)
	const sorted = effTimes.map((t) => t ?? Infinity).sort((a, b) => a - b);
	const trimmed = sorted.slice(1, 11);
	if (trimmed.some((t) => t === Infinity)) return null;
	return trimmed.reduce((sum, t) => sum + t, 0) / 10;
}

export function averageOfFive(algId: string): number | null {
	const records = getLastTimes(algId);
	if (records.length < 5) return null;
	return rollingAo5(records, records.length - 1);
}

export function averageOfTwelve(algId: string): number | null {
	const records = getLastTimes(algId);
	if (records.length < 12) return null;
	return rollingAo12(records, records.length - 1);
}

// --- Algorithm CRUD ---

export function saveAlgorithm(category: string, subset: string, name: string, algorithm: string) {
	const saved = getSavedAlgorithms();
	if (!saved[category]) {
		saved[category] = [];
	}

	const existing = saved[category].find((s) => s.subset === subset);
	if (existing) {
		const idx = existing.algorithms.findIndex((a) => a.name === name);
		if (idx !== -1) {
			existing.algorithms[idx] = {name, algorithm};
		} else {
			existing.algorithms.push({name, algorithm});
		}
	} else {
		saved[category].push({subset, algorithms: [{name, algorithm}]});
	}

	setSavedAlgorithms(saved);
}

export function deleteAlgorithm(category: string, algorithm: string) {
	const saved = getSavedAlgorithms();
	if (!saved[category]) return;

	saved[category] = saved[category]
		.map((sub) => ({
			subset: sub.subset,
			algorithms: sub.algorithms.filter(
				(a) => expandNotation(a.algorithm) !== expandNotation(algorithm)
			),
		}))
		.filter((sub) => sub.algorithms.length > 0);

	if (saved[category].length === 0) {
		delete saved[category];
	}

	const id = algToId(algorithm);
	localStorage.removeItem(PREFIX + 'Best-' + id);
	localStorage.removeItem(PREFIX + 'LastTimes-' + id);
	localStorage.removeItem(PREFIX + 'Learned-' + id);
	localStorage.removeItem(PREFIX + 'FailCount-' + id);

	setSavedAlgorithms(saved);
}

export function exportAlgorithms() {
	const saved = getSavedAlgorithms();
	const blob = new Blob([JSON.stringify(saved, null, 2)], {type: 'application/json'});
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = 'trainer_algorithms.json';
	link.click();
	URL.revokeObjectURL(url);
}

export function importAlgorithms(file: File): Promise<boolean> {
	return new Promise((resolve) => {
		const reader = new FileReader();
		reader.onload = (event) => {
			if (event.target?.result) {
				try {
					const imported = JSON.parse(event.target.result as string);
					setSavedAlgorithms(imported);
					resolve(true);
				} catch {
					resolve(false);
				}
			} else {
				resolve(false);
			}
		};
		reader.readAsText(file);
	});
}

// --- Custom Alternatives ---

const CUSTOM_ALTS_KEY = 'trainer_customAlternatives';

function makeCustomAltKey(category: string, subset: string, name: string): string {
	return `${category}::${subset}::${name}`;
}

export function getCustomAlternatives(category: string, subset: string, name: string): string[] {
	try {
		const data = JSON.parse(localStorage.getItem(CUSTOM_ALTS_KEY) || '{}');
		return data[makeCustomAltKey(category, subset, name)] || [];
	} catch {
		return [];
	}
}

export function deleteCustomAlternative(category: string, subset: string, name: string, algorithm: string) {
	const data = JSON.parse(localStorage.getItem(CUSTOM_ALTS_KEY) || '{}');
	const altKey = makeCustomAltKey(category, subset, name);
	if (!data[altKey]) return;

	const expanded = expandNotation(algorithm);
	data[altKey] = data[altKey].filter((a: string) => expandNotation(a) !== expanded);
	if (data[altKey].length === 0) delete data[altKey];

	localStorage.setItem(CUSTOM_ALTS_KEY, JSON.stringify(data));
	emitEvent('trainerDbUpdatedEvent');
}

// --- React Hook ---

export function useAlgorithmData() {
	const dbVersion = useTrainerDb();
	const [categories, setCategories] = useState<string[]>([]);

	useEffect(() => {
		initializeDefaultAlgorithms().then(() => {
			const saved = getSavedAlgorithms();
			setCategories(Object.keys(saved));
		});
	}, []);

	useEffect(() => {
		const saved = getSavedAlgorithms();
		setCategories(Object.keys(saved));
	}, [dbVersion]);

	const getSubsets = useCallback(
		(category: string): string[] => {
			const saved = getSavedAlgorithms();
			if (!saved[category]) return [];
			return saved[category].map((s) => s.subset);
		},
		[dbVersion]
	);

	/** Cases in a category, without expanding every algorithm (1LLL has 3,397). */
	const getCaseCount = useCallback(
		(category: string): number =>
			(getSavedAlgorithms()[category] || []).reduce((sum, subset) => sum + subset.algorithms.length, 0),
		[dbVersion]
	);

	const getAlgorithms = useCallback(
		(category: string, subsets: string[]): AlgorithmEntry[] => {
			const saved = getSavedAlgorithms();
			if (!saved[category]) return [];

			const result: AlgorithmEntry[] = [];
			for (const subset of subsets) {
				const data = saved[category].find((s) => s.subset === subset);
				if (data) {
					result.push(
						...data.algorithms.map((a) => ({
							...a,
							algorithm: trainerAlgText(a.algorithm),
						}))
					);
				}
			}
			return result;
		},
		[dbVersion]
	);

	const getAlgorithmsWithSubset = useCallback(
		(category: string, subsets: string[]): {subset: string; algorithms: AlgorithmEntry[]}[] => {
			const saved = getSavedAlgorithms();
			if (!saved[category]) return [];

			return subsets
				.map((subset) => {
					const data = saved[category].find((s) => s.subset === subset);
					if (!data) return null;
					return {
						subset,
						algorithms: data.algorithms.map((a) => ({
							...a,
							algorithm: trainerAlgText(a.algorithm),
						})),
					};
				})
				.filter(Boolean) as {subset: string; algorithms: AlgorithmEntry[]}[];
		},
		[dbVersion]
	);

	return {
		categories,
		getSubsets,
		getCaseCount,
		getAlgorithms,
		getAlgorithmsWithSubset,
		saveAlgorithm,
		deleteAlgorithm,
		exportAlgorithms,
		importAlgorithms,
	};
}
