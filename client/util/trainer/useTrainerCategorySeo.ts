import {useSelector} from 'react-redux';
import {
	readTrainerCatalog,
	readTrainerCategorySeo,
	TRAINER_CATALOG_SSR_KEY,
	TRAINER_CATEGORY_SSR_KEY,
	TrainerCategorySeo,
} from './category_seo';

/** The category page's name and case count the server seeded for `path`, or null (category_seo.ts). */
export function useTrainerCategorySeo(path: string): TrainerCategorySeo | null {
	const seeded = useSelector((state: any) => state?.ssr?.[TRAINER_CATEGORY_SSR_KEY]);
	return readTrainerCategorySeo(seeded, path);
}

/** The category names the server seeded for the category list page, empty elsewhere. */
export function useTrainerCatalog(path: string): string[] {
	const seeded = useSelector((state: any) => state?.ssr?.[TRAINER_CATALOG_SSR_KEY]);
	return readTrainerCatalog(seeded, path);
}
