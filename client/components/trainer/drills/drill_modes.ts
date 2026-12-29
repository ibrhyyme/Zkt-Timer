/**
 * The smart cube practices without a stop: OLL to PLL, and an endless one for every category a smart
 * cube can follow. The category of an endless one is in its name and its address (/trainer/endless-coll);
 * the one that goes through an algorithm set has the set's code in the query, as studying it has.
 */
import type {TFunction} from 'i18next';
import {categoryToSlug} from '../../../util/trainer/url/category_slug';
import type {DrillMode, EndlessMode} from '../types';

/** On the menu by name, the others behind "Other". Advanced F2L is part of endless F2L. */
export const ENDLESS_MAIN: readonly string[] = ['F2L', 'OLL', 'PLL', 'COLL', 'ZBLL'];

export type EndlessGroup = 'last_layer' | 'last_pair' | 'roux';
const ENDLESS_OTHER: readonly {group: EndlessGroup; categories: readonly string[]}[] = [
	{group: 'last_layer', categories: ['2-Look OLL', '2-Look PLL', 'ELL', 'Anti PLL', 'OLLCP', '1LLL']},
	{group: 'last_pair', categories: ['ZBLS', 'WVLS', 'SV', 'VLS', 'CLS', 'FRUF', 'VHLS']},
	{group: 'roux', categories: ['CMLL', '2-Look CMLL', 'OH-CMLL', 'L6E-EO', 'L6E-EOLR', 'SBLS', 'EO4A']},
];

const endlessMode = (category: string): EndlessMode => `endless-${categoryToSlug(category)}`;

const CATEGORY_OF_MODE = new Map<string, string>(
	[...ENDLESS_MAIN, ...ENDLESS_OTHER.flatMap(({categories}) => categories)].map((category) => [endlessMode(category), category])
);

export const ENDLESS_PATHS: readonly string[] = [...CATEGORY_OF_MODE.keys()].map((mode) => `/trainer/${mode}`);

/** The endless practice of an algorithm set. */
export const ENDLESS_SET = 'endless-set';
export const ENDLESS_SET_PATH = `/trainer/${ENDLESS_SET}`;

export function endlessSetPath(code: string): string {
	return `${ENDLESS_SET_PATH}?set=${encodeURIComponent(code)}`;
}

/** The "Other" window's groups, with the categories the library on this device has. */
export function endlessOther(library: readonly string[]): {group: EndlessGroup; categories: string[]}[] {
	return ENDLESS_OTHER.map(({group, categories}) => ({
		group,
		categories: categories.filter((category) => library.includes(category)),
	})).filter(({categories}) => categories.length);
}

/** The endless practice's address, null for a category that has none. */
export function endlessPath(category: string): string | null {
	const mode = endlessMode(category);
	return CATEGORY_OF_MODE.has(mode) ? `/trainer/${mode}` : null;
}

/** The category an endless practice goes through, null for OLL to PLL and for a set. */
export function endlessCategory(mode: DrillMode): string | null {
	return CATEGORY_OF_MODE.get(mode) ?? null;
}

export function isDrillMode(mode: string | null): mode is DrillMode {
	return mode === 'oll-to-pll' || mode === ENDLESS_SET || (mode !== null && CATEGORY_OF_MODE.has(mode));
}

export function drillTitle(mode: DrillMode, t: TFunction): string {
	// Its page has the set's name (SetEndless).
	if (mode === ENDLESS_SET) return t('trainer.menu.endless');
	const category = endlessCategory(mode);
	return category ? t('trainer.drill.endless_title', {category}) : t('trainer.drill.flow_title');
}

/** What a practice looks like, for the menu and while no cube is connected. */
export const DRILL_PICTURE: Record<'oll-to-pll' | 'endless-f2l', {category: string; algorithm: string}> = {
	// An OLL with an F perm behind it.
	'oll-to-pll': {category: 'PLL', algorithm: "R2 D' R U2 R' D R U2 R R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R"},
	// The cross, and four pairs in the wrong places.
	'endless-f2l': {category: 'F2L', algorithm: "B' U' B R U R' U2 B U' B' L' U L U' R' U' R U'"},
};
