import { foldSearchText } from '../../../util/trainer/case_search';

export interface BucketChoice {
	cubeType: string;
	cubeName: string;
	/** null: a cube type without scramble types ("Other"). */
	subset: string | null;
	label: string;
}

/**
 * The panel's cube list cut down to `cubeTypes`, in the menu's own order. Types the menu does not
 * list (the user's custom cube types) come last, in a group of their own.
 */
export function limitCubeGroups<T extends { types: string[] }>(groups: T[], cubeTypes: string[]): T[] {
	const listed = new Set(groups.flatMap((group) => group.types));
	const rest = { header: '', types: cubeTypes.filter((type) => !listed.has(type)) } as unknown as T;
	return [...groups.map((group) => ({ ...group, types: group.types.filter((type) => cubeTypes.includes(type)) })), rest].filter(
		(group) => group.types.length > 0
	);
}

/**
 * Search of the cube and scramble panel. Every word has to appear in the cube's name or the
 * scramble type's, so "roux cmll" and "cmll" both find CMLL. An exact name comes first, the cube's
 * or the scramble type's, then the cubes with the query as a word of their name ("roux" is the
 * Roux cube, not a 3x3 type called Roux-Generator), then types that start with it, then the rest.
 * Menu order decides between equals.
 */
export function searchBuckets(choices: BucketChoice[], query: string): BucketChoice[] {
	const needle = foldSearchText(query);
	if (!needle) return [];
	const words = needle.split(' ');

	const rank = (choice: BucketChoice): number => {
		const cube = foldSearchText(choice.cubeName);
		const label = foldSearchText(choice.label);
		if (cube === needle || label === needle) return 0;
		if (` ${cube} `.includes(` ${needle} `)) return 1;
		return label.startsWith(needle) ? 2 : 3;
	};

	return choices
		.filter((choice) => {
			const text = foldSearchText(`${choice.cubeName} ${choice.label}`);
			return words.every((word) => text.includes(word));
		})
		.map((choice) => ({ choice, rank: rank(choice) }))
		.sort((a, b) => a.rank - b.rank)
		.map((hit) => hit.choice);
}
