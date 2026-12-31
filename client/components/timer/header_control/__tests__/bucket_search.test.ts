import { BucketChoice, limitCubeGroups, searchBuckets } from '../bucket_search';

const choice = (cubeType: string, cubeName: string, subset: string | null, label: string): BucketChoice => ({
	cubeType,
	cubeName,
	subset,
	label,
});

const CHOICES = [
	choice('wca', 'WCA', '333', '3x3'),
	choice('wca', 'WCA', '222', '2x2'),
	choice('333', '3x3', '333mirror', 'Mirror'),
	choice('333', '3x3', 'roux', 'Roux-Generator M, U'),
	choice('333cfop', '3x3 CFOP', 'lsll2', 'Son Slot + Son Katman'),
	choice('333cfop', '3x3 CFOP', 'll', 'Son Katman'),
	choice('333cfop', '3x3 CFOP', 'coll', 'COLL'),
	choice('333cfop', '3x3 CFOP', 'cll', 'CLL'),
	choice('333roux', '3x3 Roux', 'cmll', 'CMLL'),
	choice('222', '2x2', 'cll', 'CLL'),
	choice('444', '4x4', '444wca', 'WCA'),
	choice('other', 'Diğer', null, 'Diğer'),
];
const find = (query: string) => searchBuckets(CHOICES, query).map((c) => `${c.cubeType}::${c.subset}`);

describe('searchBuckets', () => {
	it('puts the exact name first, then the ones that start with it', () => {
		expect(find('son katman')).toEqual(['333cfop::ll', '333cfop::lsll2']);
		expect(find('3x3')[0]).toBe('wca::333');
	});

	it('puts the cube of that name before scramble types called alike', () => {
		expect(find('wca')).toEqual(['wca::333', 'wca::222', '444::444wca']);
		expect(find('roux')).toEqual(['333roux::cmll', '333::roux']);
		expect(find('coll')).toEqual(['333cfop::coll']);
	});

	it('finds a scramble type through its cube as well', () => {
		expect(find('roux cmll')).toEqual(['333roux::cmll']);
		expect(find('2x2 cll')).toEqual(['222::cll']);
	});

	it('keeps the same type of two cubes apart', () => {
		expect(find('cll')).toEqual(['333cfop::cll', '222::cll']);
	});

	it('ignores case and Turkish letters', () => {
		expect(find('DIGER')).toEqual(['other::null']);
	});

	it('finds nothing for an empty or unknown query', () => {
		expect(find('  ')).toEqual([]);
		expect(find('zzz')).toEqual([]);
	});
});

describe('limitCubeGroups', () => {
	const GROUPS = [
		{ header: '', types: ['wca'] },
		{ header: '3x3', types: ['333', '333cfop'] },
		{ header: 'other', types: ['222', '444'] },
	];

	it('keeps only the given cubes, in menu order, and drops empty groups', () => {
		expect(limitCubeGroups(GROUPS, ['333cfop', 'wca'])).toEqual([
			{ header: '', types: ['wca'] },
			{ header: '3x3', types: ['333cfop'] },
		]);
		expect(limitCubeGroups(GROUPS, [])).toEqual([]);
	});

	it('puts cubes the menu does not list, such as custom types, last', () => {
		expect(limitCubeGroups(GROUPS, ['my-cube', '222'])).toEqual([
			{ header: 'other', types: ['222'] },
			{ header: '', types: ['my-cube'] },
		]);
	});
});
