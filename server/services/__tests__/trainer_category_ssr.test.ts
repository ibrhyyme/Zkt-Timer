jest.mock('../logger', () => ({logger: {warn: jest.fn(), info: jest.fn(), error: jest.fn()}}));
const mockLibrary = jest.fn();
jest.mock('../../util/trainer_library', () => ({
	...jest.requireActual('../../util/trainer_library'),
	getTrainerLibrary: () => mockLibrary(),
}));

import fs from 'fs';
import {buildTrainerLibrary, publicLibraryPath} from '../../util/trainer_library';
import {seedTrainerCategory} from '../trainer_category_ssr';

const publicLibrary = buildTrainerLibrary(fs.readFileSync(publicLibraryPath(), 'utf8'), false);

/** Seeds `path` and returns the router's answer with what went into the store. */
function seed(path: string) {
	const dispatch = jest.fn();
	const known = seedTrainerCategory({dispatch} as any, path);
	return {known, seo: dispatch.mock.calls[0]?.[0].payload.value};
}

const cases = (seo: any) => seo.page.groups.flatMap((group: any) => group.cases);

describe('seedTrainerCategory', () => {
	beforeEach(() => mockLibrary.mockReturnValue(publicLibrary));

	it('writes out every case of a category with a text', () => {
		for (const [slug, count] of [['oll', 57], ['pll', 21], ['f2l', 164], ['2x2-cll', 40]] as const) {
			const {known, seo} = seed(`/trainer/algorithms/${slug}`);
			expect(known).toBe(true);
			expect(seo.caseCount).toBe(count);
			expect(cases(seo)).toHaveLength(count);
			expect(cases(seo).every((c: any) => c.name && c.algorithm.split(' ').length >= 3)).toBe(true);
		}
	});

	it('never writes out a category without a text, private ones included', () => {
		const secret = {...publicLibrary, mains: [...publicLibrary.mains, {category: '1LLL', subsets: [{subset: 'A', algorithms: [{name: 'x', algorithm: 'R U R2', alternativeCount: 0}]}]}]};
		mockLibrary.mockReturnValue(secret);
		for (const slug of ['1lll', 'zbls']) {
			const {known, seo} = seed(`/trainer/algorithms/${slug}`);
			expect(known).toBe(true);
			expect(seo.page).toBeUndefined();
		}
	});

	it('takes the algorithms from the public file even when the served library differs', () => {
		const served = {...publicLibrary, mains: [{category: 'PLL', subsets: [{subset: 'A', algorithms: [{name: 'T', algorithm: 'PRIVATE', alternativeCount: 0}]}]}]};
		mockLibrary.mockReturnValue(served);
		expect(JSON.stringify(seed('/trainer/algorithms/pll').seo)).not.toContain('PRIVATE');
	});

	it('links only to categories the library has', () => {
		const names = publicLibrary.mains.map((main) => main.category);
		for (const slug of ['oll', 'pll', 'f2l', '2-look-oll', '2-look-pll', '2x2-cll', '2x2-pbl', '4x4-pll-parity']) {
			const {seo} = seed(`/trainer/algorithms/${slug}`);
			expect(seo.page.related.length).toBeGreaterThan(0);
			expect(seo.page.related.every((name: string) => names.includes(name))).toBe(true);
		}
	});

	it('does not call a category unknown in production while the private library is missing', () => {
		const prevEnv = process.env.NODE_ENV;
		process.env.NODE_ENV = 'production';
		try {
			expect(seed('/trainer/algorithms/1lll').known).toBe(true);
			mockLibrary.mockReturnValue({...publicLibrary, private: true});
			expect(seed('/trainer/algorithms/nope').known).toBe(false);
		} finally {
			process.env.NODE_ENV = prevEnv;
		}
	});

	it('gives the catalog page the names of the categories with cases, nothing else of the library', () => {
		const secret = {category: '1LLL', subsets: [{subset: 'SECRET', algorithms: [{name: 'x', algorithm: 'PRIVATE', alternativeCount: 0}]}]};
		mockLibrary.mockReturnValue({...publicLibrary, mains: [secret, {category: 'Empty', subsets: []}, {category: '2x2 CLL', subsets: secret.subsets}]});
		expect(seed('/trainer/algorithms')).toEqual({known: true, seo: ['1LLL', '2x2 CLL']});
		expect(seed('/trainer').seo).toBeUndefined();
		mockLibrary.mockImplementation(() => {
			throw new Error('unreadable');
		});
		expect(seed('/trainer/algorithms')).toEqual({known: true, seo: undefined});
	});

	it('tells an unknown category from an unreadable library and from other pages', () => {
		expect(seed('/trainer/algorithms/nope').known).toBe(false);
		expect(seed('/trainer/algorithms/OLL/').known).toBe(true);
		expect(seed('/trainer/community').known).toBe(true);
		mockLibrary.mockImplementation(() => {
			throw new Error('unreadable');
		});
		expect(seed('/trainer/algorithms/nope').known).toBe(true);
	});
});
