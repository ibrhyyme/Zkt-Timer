import {
	WCA_IMPORT_EVENTS,
	bucketMapKey,
	deriveBucket,
	getImportSubsets,
	pickedImportBucket,
	storedImportBucket,
} from '../session_bucket';

describe('deriveBucket', () => {
	it('reads a plain WCA event as the wca bucket', () => {
		expect(deriveBucket('333')).toEqual({ cubeType: '333', bucketCube: '333', subset: null });
		expect(deriveBucket('wca/444')).toEqual({ cubeType: '444', bucketCube: '444', subset: null });
	});

	it('reads VARIANT_MAP ids, method cube types included', () => {
		expect(deriveBucket('333oh')).toEqual({ cubeType: '333', bucketCube: '333', subset: '333oh' });
		expect(deriveBucket('pll')).toEqual({ cubeType: '333', bucketCube: '333cfop', subset: 'pll' });
	});

	it('reads an explicit cube_type/subset pair', () => {
		expect(deriveBucket('444/RrUu')).toEqual({ cubeType: '444', bucketCube: '444', subset: 'RrUu' });
		expect(deriveBucket('333cfop/f2l')).toEqual({ cubeType: '333', bucketCube: '333cfop', subset: 'f2l' });
	});
});

describe('bucketMapKey', () => {
	it('round-trips through deriveBucket', () => {
		const cases: [string, string | null][] = [
			['wca', '333'],
			['333', null],
			['333', '333o'],
			['444', 'RrUu'],
			['333cfop', 'pll'],
			['222', '222eg0'],
		];
		for (const [ct, sub] of cases) {
			const d = deriveBucket(bucketMapKey(ct, sub));
			const expected = ct === 'wca' ? { bucketCube: sub, subset: null } : { bucketCube: ct, subset: sub };
			expect({ bucketCube: d.bucketCube, subset: d.subset }).toEqual(expected);
		}
	});
});

describe('getImportSubsets', () => {
	it('lists WCA first for a WCA event, so an empty subset no longer shows a practice subset', () => {
		const s333 = getImportSubsets('333');
		expect(s333[0]).toEqual({ id: '', label: 'WCA' });
		expect(s333.filter((s) => s.id === '')).toHaveLength(1);
		expect(s333.some((s) => s.id === '333oh')).toBe(true);

		const s222 = getImportSubsets('222');
		expect(s222[0]).toEqual({ id: '', label: 'WCA' });
		expect(s222.filter((s) => s.id === '')).toHaveLength(1);
	});

	it('lists WCA first for a practice cube too, so a PLL session can go back to WCA', () => {
		expect(getImportSubsets('333cfop').slice(0, 2).map((s) => s.id)).toEqual(['', 'pll']);
	});
});

// A wrong value here is written into every solve of the imported session.
describe('a choice in the cube panel', () => {
	const stored = (rawId: string, cubeType: string, subset?: string | null) => {
		const picked = pickedImportBucket(deriveBucket(rawId), cubeType, subset);
		return storedImportBucket(picked.cubeType, picked.subset);
	};

	it('stores a cube alone, and the "WCA" entry, as the WCA event', () => {
		for (const event of WCA_IMPORT_EVENTS) {
			expect(stored('333', event)).toEqual({ cube_type: 'wca', scramble_subset: event });
			expect(stored('333', event, null)).toEqual({ cube_type: 'wca', scramble_subset: event });
			expect(stored(event, event, null)).toEqual({ cube_type: 'wca', scramble_subset: event });
		}
	});

	it('stores a scramble type under its own cube, never under wca', () => {
		expect(stored('333', '333', '333oh')).toEqual({ cube_type: '333', scramble_subset: '333oh' });
		expect(stored('222', '222', '222eg0')).toEqual({ cube_type: '222', scramble_subset: '222eg0' });
		// Found by the search while the row is on another cube
		expect(stored('333', '444', 'RrUu')).toEqual({ cube_type: '444', scramble_subset: 'RrUu' });
		expect(stored('pll', '222', '222eg0')).toEqual({ cube_type: '222', scramble_subset: '222eg0' });
	});

	it('keeps a method session on its method, though the row shows the event', () => {
		expect(stored('pll', '333', 'oll')).toEqual({ cube_type: '333cfop', scramble_subset: 'oll' });
	});

	it('stores the "WCA" entry of a practice session as the WCA event', () => {
		expect(stored('pll', '333', null)).toEqual({ cube_type: 'wca', scramble_subset: '333' });
		expect(stored('cmll', '333', null)).toEqual({ cube_type: 'wca', scramble_subset: '333' });
		expect(stored('222eg0', '222', null)).toEqual({ cube_type: 'wca', scramble_subset: '222' });
	});

	it('stores what the row then shows', () => {
		for (const event of WCA_IMPORT_EVENTS) {
			for (const { id } of getImportSubsets(event)) {
				const picked = pickedImportBucket(deriveBucket('333'), event, id || null);
				const row = deriveBucket(bucketMapKey(picked.cubeType, picked.subset));
				expect(row).toEqual({ cubeType: event, bucketCube: event, subset: id || null });
			}
		}
	});
});
