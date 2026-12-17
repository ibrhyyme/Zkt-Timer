import {matchesRegion, isCountry} from '../competition-region';

describe('matchesRegion', () => {
	it('lets everything through for the whole world', () => {
		expect(matchesRegion('DE', '')).toBe(true);
		expect(matchesRegion('XW', '')).toBe(true);
		expect(matchesRegion(undefined, '')).toBe(true);
	});

	it('matches a country by its code', () => {
		expect(matchesRegion('TR', 'TR')).toBe(true);
		expect(matchesRegion('tr', 'TR')).toBe(true);
		expect(matchesRegion('DE', 'TR')).toBe(false);
	});

	it('matches a continent through the WCA country table', () => {
		expect(matchesRegion('TR', '_Europe')).toBe(true);
		expect(matchesRegion('JP', '_Europe')).toBe(false);
		expect(matchesRegion('US', '_North America')).toBe(true);
	});

	// FMC held in several cities at once carries a made-up country per continent.
	it('places WCA multi-location competitions on their continent', () => {
		expect(matchesRegion('XE', '_Europe')).toBe(true);
		expect(matchesRegion('XA', '_Asia')).toBe(true);
		expect(matchesRegion('XW', '_Europe')).toBe(false);
		expect(matchesRegion('XE', 'DE')).toBe(false);
	});

	it('keeps a competition without a country out of any narrowed region', () => {
		expect(matchesRegion(null, '_Europe')).toBe(false);
		expect(matchesRegion('', 'TR')).toBe(false);
	});
});

describe('isCountry', () => {
	it('knows WCA countries and nothing else', () => {
		expect(isCountry('TR')).toBe(true);
		expect(isCountry('XE')).toBe(false);
		expect(isCountry('NONE')).toBe(false);
		expect(isCountry('')).toBe(false);
	});
});
