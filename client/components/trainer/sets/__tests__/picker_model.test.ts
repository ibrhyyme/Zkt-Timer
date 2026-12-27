/**
 * Set picker model (trainer-sets 5): library tree, address, default variant, limit, and the
 * fallback to the library algorithm when the server refuses a variant (5.5).
 */
import {
	addedItemIds,
	applyVariantFallback,
	buildPickerSearch,
	buildPickerTree,
	defaultVariant,
	groupSelection,
	parsePickerGroup,
	remainingSlots,
	type PickerSelectionItem,
} from '../picker/picker_model';
import type {AlgorithmSubset} from '../../types';

const LIBRARY: Record<string, AlgorithmSubset[]> = {
	PLL: [
		{subset: 'Adj corners', algorithms: [{name: 'Aa perm', algorithm: 'A1'}, {name: 'T perm', algorithm: 'T1'}]},
		{subset: 'Edge perm', algorithms: [{name: 'Ua perm', algorithm: 'U1'}]},
	],
	'2x2 CLL': [{subset: 'Sune', algorithms: [{name: 'CLL S 1', algorithm: 'C1'}]}, {subset: 'H', algorithms: [{name: 'CLL H 1', algorithm: 'C2'}]}],
	'Pyraminx LL': [{subset: 'Default', algorithms: [{name: 'Sune', algorithm: 'P1'}]}],
	OLL: [{subset: 'Dot', algorithms: [{name: 'OLL 1', algorithm: 'O1'}]}, {subset: 'Empty', algorithms: []}],
};

describe('buildPickerTree', () => {
	const tree = buildPickerTree(LIBRARY);

	it('groups categories under puzzles in the selector order', () => {
		expect(tree.map((p) => p.cubeType)).toEqual(['3x3', '2x2', 'Pyraminx']);
		expect(tree[0].categories.map((c) => c.category)).toEqual(['PLL', 'OLL']);
	});

	it('lists a category with every group of it', () => {
		expect(tree[0].categories[0].cases.map((c) => c.subset)).toEqual(['Adj corners', 'Adj corners', 'Edge perm']);
		expect(tree[0].categories[1].cases.map((c) => c.name)).toEqual(['OLL 1']);
	});

	it('keys cases by category::name and keeps the library text', () => {
		expect(tree[0].categories[0].cases[0]).toEqual({key: 'PLL::Aa perm', category: 'PLL', subset: 'Adj corners', name: 'Aa perm', libraryAlg: 'A1'});
	});
});

describe('address', () => {
	it('round trips a category', () => {
		expect(parsePickerGroup(buildPickerSearch('2x2 CLL'))).toBe('2x2 CLL');
		expect(buildPickerSearch(null)).toBe('');
		expect(parsePickerGroup('')).toBeNull();
	});

	it('opens the category of an old link to one of its groups', () => {
		expect(parsePickerGroup('?group=PLL&sub=Edge+perm')).toBe('PLL');
	});
});

describe('selection', () => {
	it('defaults to the device text, else the library text', () => {
		expect(defaultVariant('A1', "R U R'")).toBe("R U R'");
		expect(defaultVariant('A1', '  ')).toBe('A1');
		expect(defaultVariant('A1', null)).toBe('A1');
	});

	it('counts the room left in a set of 500', () => {
		expect(remainingSlots(0, 0)).toBe(500);
		expect(remainingSlots(490, 8)).toBe(2);
		expect(remainingSlots(499, 5)).toBe(0);
	});

	it('groups the selection by category in first appearance order', () => {
		const item = (category: string, name: string): PickerSelectionItem => ({key: `${category}::${name}`, category, case_name: name, subset: '', algorithm: 'x'});
		const groups = groupSelection([item('OLL', 'OLL 1'), item('PLL', 'T perm'), item('OLL', 'OLL 2')]);
		expect(groups.map((g) => [g.category, g.items.length])).toEqual([['OLL', 2], ['PLL', 1]]);
	});
});

describe('applyVariantFallback', () => {
	const library: Record<string, string> = {'PLL::T perm': 'T1', 'PLL::Aa perm': 'A1'};
	const libraryAlgOf = (key: string) => library[key] || null;

	it('swaps refused rows to the library text and keeps the others', () => {
		const items = [
			{category: 'PLL', case_name: 'T perm', algorithm: 'my guest alg'},
			{category: 'PLL', case_name: 'Aa perm', algorithm: 'A1'},
		];
		const res = applyVariantFallback(items, ['PLL::T perm'], libraryAlgOf);
		expect(res.items).toEqual([
			{category: 'PLL', case_name: 'T perm', algorithm: 'T1'},
			{category: 'PLL', case_name: 'Aa perm', algorithm: 'A1'},
		]);
		expect(res.replaced).toEqual(['PLL::T perm']);
		expect(res.unfixable).toEqual([]);
	});

	it('cannot fix a row already on the library text or an unknown case', () => {
		const items = [
			{category: 'PLL', case_name: 'Aa perm', algorithm: 'A1'},
			{category: 'PLL', case_name: 'Zz perm', algorithm: 'Z'},
		];
		const res = applyVariantFallback(items, ['PLL::Aa perm', 'PLL::Zz perm'], libraryAlgOf);
		expect(res.replaced).toEqual([]);
		expect(res.unfixable).toEqual(['PLL::Aa perm', 'PLL::Zz perm']);
	});
});

describe('addedItemIds', () => {
	it('lists the rows whose case is new', () => {
		const after = [
			{id: 'a', category: 'PLL', case_name: 'Aa perm'},
			{id: 'b', category: 'PLL', case_name: 'T perm'},
		];
		expect(addedItemIds(['PLL::Aa perm'], after)).toEqual(['b']);
	});
});
