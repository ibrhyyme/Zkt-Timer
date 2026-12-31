import fs from 'fs';
import type {Store} from 'redux';
import {setSsrValue} from '../../client/actions/ssr';
import {
	CategoryCaseGroup,
	findTrainerCategorySeo,
	isTrainerCatalogPath,
	TRAINER_CATALOG_SSR_KEY,
	TRAINER_CATEGORY_SSR_KEY,
	trainerCategoryNames,
	trainerCategorySlugFromPath,
} from '../../client/util/trainer/category_seo';
import {hasCategoryText, relatedCategories} from '../../client/util/trainer/category_page';
import {trainerAlgText} from '../../client/util/trainer/set_queue';
import {categoryToSlug} from '../../client/util/trainer/url/category_slug';
import {getTrainerLibrary, publicLibraryPath} from '../util/trainer_library';
import type {Library} from '../util/alg_catalog';
import {logger} from './logger';

let publicLibrary: Library | null = null;

/**
 * The cases of a category with a text, algorithms included. From the public file on purpose,
 * never from getTrainerLibrary(): this goes into the HTML every crawler gets, and the served
 * library holds private categories.
 */
function publicCaseGroups(category: string): CategoryCaseGroup[] {
	publicLibrary = publicLibrary || (JSON.parse(fs.readFileSync(publicLibraryPath(), 'utf8')) as Library);
	return (publicLibrary[category] || []).map((group) => ({
		subset: group.subset,
		cases: group.algorithms.map((alg) => ({name: alg.name, algorithm: trainerAlgText(alg.algorithm)})),
	}));
}

/**
 * Seeds a trainer category page's name and case count into the SSR store, so its title,
 * description and h1 name the category (client/util/trainer/category_seo.ts). Read from the
 * library the server serves, which is what a visitor's category page shows. The category list
 * page gets the names of the categories, and nothing else of the library. Other paths are left
 * alone; an unknown slug writes null and the page keeps the catalog's copy.
 *
 * Returns false only when the full library was read and has no such category, so the router can
 * answer 404. An unreadable library says nothing about the address, and neither does the public
 * stand-in in production (the private file missing): it lacks the newer categories, and a 404
 * would drop their pages from Google. The page is served then.
 */
export function seedTrainerCategory(store: Store<any>, path: string): boolean {
	const slug = trainerCategorySlugFromPath(path);
	const catalog = isTrainerCatalogPath(path);
	if (!slug && !catalog) return true;
	try {
		if (catalog) {
			store.dispatch(setSsrValue(TRAINER_CATALOG_SSR_KEY, trainerCategoryNames(getTrainerLibrary().mains)));
			return true;
		}
		const {mains, private: isFull} = getTrainerLibrary();
		const seo = findTrainerCategorySeo(mains, slug);
		if (seo && hasCategoryText(seo.category)) {
			seo.page = {
				groups: publicCaseGroups(seo.category),
				related: relatedCategories(seo.category, mains.map((main) => main.category)),
			};
		}
		store.dispatch(setSsrValue(TRAINER_CATEGORY_SSR_KEY, seo));
		if (!isFull && process.env.NODE_ENV === 'production') return true;
		return mains.some((main) => categoryToSlug(main.category) === slug);
	} catch (e) {
		logger.warn('SSR trainer category seed failed', {path, error: (e as Error)?.message || e});
		return true;
	}
}
