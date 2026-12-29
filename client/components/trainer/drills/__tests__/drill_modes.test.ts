import {readFileSync} from 'fs';
import {canStudyWithSmartCube} from '../../../../util/trainer/set_queue';
import {
	ATTACK_CATEGORIES,
	ATTACK_PATHS,
	attackCategory,
	attackPath,
	ENDLESS_MAIN,
	ENDLESS_SET,
	endlessCategory,
	endlessOther,
	endlessPath,
	endlessSetPath,
	isDrillMode,
} from '../drill_modes';

const library = Object.keys(JSON.parse(readFileSync('public/trainer/default-algs.json', 'utf8')));

describe('the endless practices', () => {
	it('every category a smart cube can follow has one, Advanced F2L inside endless F2L', () => {
		const smart = library.filter(canStudyWithSmartCube);
		const listed = [...ENDLESS_MAIN, ...endlessOther(library).flatMap(({categories}) => categories)];
		expect([...listed].sort()).toEqual(smart.filter((category) => category !== 'Advanced F2L').sort());
		expect(endlessPath('Advanced F2L')).toBeNull();
		expect(endlessPath('2x2 CLL')).toBeNull();
	});

	it('the address names the category', () => {
		expect(endlessPath('F2L')).toBe('/trainer/endless-f2l');
		expect(endlessPath('2-Look OLL')).toBe('/trainer/endless-2-look-oll');
		expect(endlessCategory('endless-l6e-eolr')).toBe('L6E-EOLR');
		expect(endlessCategory('oll-to-pll')).toBeNull();
		expect(isDrillMode('endless-megaminx-oll')).toBe(false);
		expect(isDrillMode('smart')).toBe(false);
	});

	it("a set's has the set's code in the query", () => {
		expect(endlessSetPath('Aa1Bb2Cc3D')).toBe('/trainer/endless-set?set=Aa1Bb2Cc3D');
		expect(isDrillMode(ENDLESS_SET)).toBe(true);
		expect(endlessCategory(ENDLESS_SET)).toBeNull();
	});

	it('the window leaves out what the library here does not have', () => {
		expect(endlessOther(['OLL', 'SV', 'CMLL'])).toEqual([
			{group: 'last_pair', categories: ['SV']},
			{group: 'roux', categories: ['CMLL']},
		]);
	});
});

describe('Attack', () => {
	it('PLL and OLL have one, each at its own address', () => {
		expect(ATTACK_PATHS).toEqual(['/trainer/attack-pll', '/trainer/attack-oll']);
		expect(attackPath('OLL')).toBe('/trainer/attack-oll');
		expect(attackCategory('attack-pll')).toBe('PLL');
		expect(isDrillMode('attack-oll')).toBe(true);
		for (const mode of ['attack-coll', 'attack-', 'endless-pll', 'smart']) expect(attackCategory(mode)).toBeNull();
		expect(isDrillMode('attack-coll')).toBe(false);
		expect(endlessCategory('attack-pll')).toBeNull();
	});

	it('goes through the category as it is known: 21 PLLs, 57 OLLs, whatever the library', () => {
		const cases = JSON.parse(readFileSync('public/trainer/default-algs.json', 'utf8'));
		const count = (category: string) =>
			cases[category].reduce((sum: number, {algorithms}: {algorithms: unknown[]}) => sum + algorithms.length, 0);
		expect(ATTACK_CATEGORIES.map(count)).toEqual([21, 57]);
	});
});
