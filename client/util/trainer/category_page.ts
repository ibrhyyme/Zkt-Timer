/**
 * The category pages that carry their own text (/trainer/algorithms/oll and seven more): an
 * introduction, sections under the cases, links to related categories and each algorithm written
 * out. The server body (PageSummary) and the page (AlgorithmSelector) read this one list, so
 * both print the same page. Every other category keeps only its cases and heading.
 *
 * The algorithms are printed in the HTML from the public library alone (default-algs.json):
 * a category of the private one must not join this list. React free so it runs in node.
 */
import {categoryInfoKey} from './catalog';
import {isHiddenSubset, subsetLabel} from './subset_label';

type Translate = (key: string, options?: any) => any;

/** Categories with a text, and the ones each links to. */
const RELATED_CATEGORIES: Record<string, readonly string[]> = {
	OLL: ['2-Look OLL', 'PLL', 'F2L'],
	PLL: ['2-Look PLL', 'OLL', '4x4 PLL Parity'],
	F2L: ['OLL', 'ZBLS', 'VHLS'],
	'2-Look OLL': ['OLL', '2-Look PLL'],
	'2-Look PLL': ['PLL', '2-Look OLL'],
	'2x2 CLL': ['2x2 EG1', '2x2 EG2', '2x2 PBL'],
	'2x2 PBL': ['2x2 CLL'],
	'4x4 PLL Parity': ['PLL', '4x4 OLL Parity'],
};

export function hasCategoryText(category: string): boolean {
	return Object.prototype.hasOwnProperty.call(RELATED_CATEGORIES, category);
}

/** The related categories that `available` (the served or the device's library) really has. */
export function relatedCategories(category: string, available: readonly string[]): string[] {
	return hasCategoryText(category) ? RELATED_CATEGORIES[category].filter((name) => available.includes(name)) : [];
}

export interface CategoryText {
	/** What the set is, and how the page works. A computer has the first above the cases, the rest is under them. */
	intro: string[];
	/** Sections under the cases, for InfoSections (which checks the shape). */
	sections: unknown;
}

export function categoryText(category: string, t: Translate): CategoryText | null {
	if (!hasCategoryText(category)) return null;
	const key = `trainer.cat_page.text.${categoryInfoKey(category)}`;
	return {
		intro: [t(`${key}.intro`), t('trainer.cat_page.how_to')],
		sections: t(`${key}.sections`, {returnObjects: true}),
	};
}

/** The page's h1, on the server and in the app. */
export function categoryHeading(category: string, caseCount: number, t: Translate): string {
	return t('trainer.cat_page.heading', {name: category, count: caseCount});
}

/** Pictures drawn in perspective or showing two layers: "seen from above" would be wrong. */
const NOT_FROM_ABOVE: ReadonlySet<string> = new Set(['F2L', '2x2 PBL']);

/** What a case's picture shows, in words. */
export function casePictureLabel(category: string, name: string, subset: string, t: Translate): string {
	const group = isHiddenSubset(subset) ? category : subsetLabel(t, subset);
	return NOT_FROM_ABOVE.has(category) ? `${name}, ${group}` : t('trainer.cat_page.pattern_label', {name, group});
}
