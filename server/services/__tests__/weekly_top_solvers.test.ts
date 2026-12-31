import {fastestSeconds, topSolverWeek} from '../weekly_top_solvers';
import {SCRAMBLE_SUBSETS} from '../../../client/util/cubes/scramble_subsets';
import {adminMessageLanguage} from '../../../shared/i18n_language';

jest.mock('../../database');

it('runs a week from Monday 00:00 to the next one in Istanbul', () => {
	const week = {start: new Date('2026-12-27T21:00:00Z'), end: new Date('2027-01-03T21:00:00Z')};
	expect(topSolverWeek('2026-12-28')).toEqual(week);
	expect(topSolverWeek('2027-01-03')).toEqual(week);
	expect(topSolverWeek('2027-01-04').start).toEqual(week.end);
});

describe('fastestSeconds', () => {
	it('holds a whole solve to its puzzle, whatever the scramble type', () => {
		for (const subset of ['333o', '333oh', '333mirror', '333ni', '2gen']) expect(fastestSeconds('333', subset)).toBe(2.5);
		for (const subset of ['', 'RrUu', '444bld']) expect(fastestSeconds('444', subset)).toBe(13);
		expect(fastestSeconds('555', '555bld')).toBe(27);
		expect(fastestSeconds('wca', '333')).toBe(2.5);
		expect(fastestSeconds('333cfop', 'f2l')).toBe(2.5);
	});

	it('lets a single step be quick', () => {
		expect(fastestSeconds('333cfop', 'pll')).toBe(0.3);
		expect(fastestSeconds('444', '444ll')).toBe(0.3);
		expect(fastestSeconds('444yau', '444l8e')).toBe(2.5);
	});

	// A new subset of these puzzles must be sorted into a step or a whole solve on purpose.
	it('names every subset that is shorter than its puzzle', () => {
		const shorter = ['333', '444', '555', '666', '777', 'minx', 'sq1'].flatMap((type) =>
			SCRAMBLE_SUBSETS[type].filter((s) => fastestSeconds(type, s.id) < fastestSeconds(type, null)).map((s) => s.id)
		);
		expect(shorter).toEqual([
			...['4edge', '444ll', '444ell', '444edo', '444cto', '5edge', '6edge', '7edge'],
			...['minx2g', 'mgms2l', 'sqrcsp', 'sq1pll'],
		]);
	});
});

it('writes to members in Turkish or English only', () => {
	expect(['tr', 'tr-TR', 'en', 'de', 'ja', null].map(adminMessageLanguage)).toEqual(['tr', 'tr', 'en', 'en', 'en', 'en']);
});
