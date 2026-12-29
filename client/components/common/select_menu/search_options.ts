// The search of a long SelectMenu (SearchSelect.tsx). Pure, tested in node.

import type {FancyDropdownGroup, FancyDropdownOption} from '../../timer/header_control/FancyDropdown';
import {foldSearchText} from '../../../util/trainer/case_search';

// Letters with no accent to strip: a Pole types "wlochy", a Vietnamese speaker "dan mach".
const LETTERS: Record<string, string> = {ł: 'l', đ: 'd', ð: 'd', ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', þ: 'th'};

/** Lower case, no accents, Turkish I and İ alike, one kind of apostrophe and dash. */
export function foldForSearch(text: string): string {
	return foldSearchText(text)
		.replace(/[łđðøæœßþ]/g, (c) => LETTERS[c])
		.replace(/['’ʼ`]/g, '')
		.replace(/[-‐–]/g, ' ');
}

// 0: a name is exactly it, 1: a name starts with it, 2: a word in a name does, 3: somewhere
// inside. -1: not found.
function rank(option: FancyDropdownOption, query: string): number {
	const names = option.keywords ?? (typeof option.label === 'string' ? [option.label] : []);
	let best = -1;
	for (const name of names) {
		const folded = foldForSearch(name);
		const at = folded.indexOf(query);
		if (at < 0) continue;
		const word = ` ${folded}`.includes(` ${query}`);
		const found = folded === query ? 0 : at === 0 ? 1 : word ? 2 : 3;
		if (best < 0 || found < best) best = found;
	}
	return best;
}

/** The groups with only the rows that match, closest matches first in each. All of them for an empty query. */
export function searchOptionGroups(groups: FancyDropdownGroup[], query: string): FancyDropdownGroup[] {
	const folded = foldForSearch(query);
	if (!folded) return groups;
	return groups
		.map((group) => ({
			...group,
			options: group.options
				.map((option) => ({option, found: rank(option, folded)}))
				.filter((row) => row.found >= 0)
				.sort((x, y) => x.found - y.found)
				.map((row) => row.option),
		}))
		.filter((group) => group.options.length > 0);
}
