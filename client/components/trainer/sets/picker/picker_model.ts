/**
 * Pure model of the set picker (trainer-sets 5): the library as puzzle → category → case, the
 * category's address, the default variant of a case, the selection limit and the fallback when the
 * server refuses a variant. React free so it is testable in node.
 */
import {algSetCaseKey, ALG_SET_LIMITS, CUBE_TYPE_ORDER, cubeTypeOfCategory, type TrainerCubeType} from '../../../../../shared/trainer/alg_sets';
import type {AlgorithmSubset} from '../../types';

// ── Library tree ────────────────────────────────────────────────────────

export interface PickerCase {
	/** `category::name` */
	key: string;
	category: string;
	subset: string;
	name: string;
	/** Library main algorithm, as written. */
	libraryAlg: string;
}

export interface PickerCategory {
	category: string;
	cases: PickerCase[];
}

export interface PickerPuzzle {
	cubeType: TrainerCubeType;
	categories: PickerCategory[];
}

/** Library grouped by puzzle in CUBE_TYPE_ORDER; categories and cases keep the library order. */
export function buildPickerTree(library: Record<string, AlgorithmSubset[]> | null | undefined): PickerPuzzle[] {
	if (!library) return [];
	const byType = new Map<TrainerCubeType, PickerCategory[]>();
	for (const category of Object.keys(library)) {
		const cases = library[category].flatMap(({subset, algorithms}) =>
			algorithms.map(({name, algorithm}) => ({
				key: algSetCaseKey(category, name),
				category,
				subset,
				name,
				libraryAlg: algorithm,
			}))
		);
		if (!cases.length) continue;
		const cubeType = cubeTypeOfCategory(category);
		byType.set(cubeType, [...(byType.get(cubeType) || []), {category, cases}]);
	}
	return CUBE_TYPE_ORDER.filter((ct) => byType.has(ct)).map((ct) => ({cubeType: ct, categories: byType.get(ct)!}));
}

export function findPickerCategory(tree: PickerPuzzle[], category: string | null): PickerCategory | null {
	if (!category) return null;
	for (const puzzle of tree) {
		const found = puzzle.categories.find((c) => c.category === category);
		if (found) return found;
	}
	return null;
}

// ── Address (?group=<category>) ─────────────────────────────────────────

/** The category the picker shows, null on its first step. */
export function parsePickerGroup(search: string | null | undefined): string | null {
	return new URLSearchParams(search || '').get('group');
}

export function buildPickerSearch(category: string | null): string {
	return category ? `?${new URLSearchParams({group: category})}` : '';
}

// ── Selection ───────────────────────────────────────────────────────────

export interface PickerSelectionItem {
	key: string;
	category: string;
	case_name: string;
	subset: string;
	/** The variant this set gets for the case, as written. */
	algorithm: string;
}

/**
 * The variant a case gets without a choice (5.4): the algorithm the user already runs for it in
 * the trainer (this device's library copy), else the library main algorithm.
 */
export function defaultVariant(libraryAlg: string, deviceAlg: string | null | undefined): string {
	return typeof deviceAlg === 'string' && deviceAlg.trim() ? deviceAlg : libraryAlg;
}

/** How many more cases fit in the set. */
export function remainingSlots(setItemCount: number, selectedCount: number): number {
	return Math.max(0, ALG_SET_LIMITS.MAX_ITEMS_PER_SET - Math.max(0, setItemCount) - Math.max(0, selectedCount));
}

/** Count per category of a list of `category::name` keys or items. */
export function countByCategory(items: Iterable<{category: string}>): Map<string, number> {
	const out = new Map<string, number>();
	for (const item of items) out.set(item.category, (out.get(item.category) || 0) + 1);
	return out;
}

/** Selection grouped by category, categories in first appearance order (the selection sheet). */
export function groupSelection(items: PickerSelectionItem[]): {category: string; items: PickerSelectionItem[]}[] {
	const groups: {category: string; items: PickerSelectionItem[]}[] = [];
	const byCategory = new Map<string, {category: string; items: PickerSelectionItem[]}>();
	for (const item of items) {
		let group = byCategory.get(item.category);
		if (!group) {
			group = {category: item.category, items: []};
			byCategory.set(item.category, group);
			groups.push(group);
		}
		group.items.push(item);
	}
	return groups;
}

// ── Server refusal fallback (5.5) ───────────────────────────────────────

export interface AddItemInput {
	category: string;
	case_name: string;
	algorithm: string;
}

export interface VariantFallback {
	/** The request to send again, refused rows on the library main algorithm. */
	items: AddItemInput[];
	/** Keys whose algorithm was swapped for the library one. */
	replaced: string[];
	/** Keys the swap cannot fix (already the library text, or the case is not in the library). */
	unfixable: string[];
}

/**
 * The server refused some rows (ALG_SET_UNKNOWN_ALGORITHM / _CASE with `rejected` keys). A
 * default variant may be a guest alternative or an old edited copy the server does not know; it
 * is replaced by the library main algorithm so the selection is not lost. A row already on the
 * library text, or a case the library lacks, cannot be fixed this way.
 */
export function applyVariantFallback(
	items: AddItemInput[],
	rejectedKeys: readonly string[],
	libraryAlgOf: (key: string) => string | null
): VariantFallback {
	const rejected = new Set(rejectedKeys);
	const replaced: string[] = [];
	const unfixable: string[] = [];
	const out = items.map((item) => {
		const key = algSetCaseKey(item.category, item.case_name);
		if (!rejected.has(key)) return item;
		const libraryAlg = libraryAlgOf(key);
		if (!libraryAlg || libraryAlg === item.algorithm) {
			unfixable.push(key);
			return item;
		}
		replaced.push(key);
		return {...item, algorithm: libraryAlg};
	});
	return {items: out, replaced, unfixable};
}

/** Ids of the rows a set gained (rows whose case was not there before). */
export function addedItemIds(before: Iterable<string>, after: {id: string; category: string; case_name: string}[]): string[] {
	const had = new Set(before);
	return after.filter((row) => !had.has(algSetCaseKey(row.category, row.case_name))).map((row) => row.id);
}
