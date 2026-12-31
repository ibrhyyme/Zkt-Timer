import {AD_CLIENT, AD_UNITS, isAdPage, pickAdSize} from '../ad_units';

describe('the size of the ad', () => {
	it('is the larger one where it fits, with the line above it', () => {
		expect(pickAdSize('phone', 390, 138)).toEqual({width: 320, height: 100});
		expect(pickAdSize('phone', 375, 137)).toEqual({width: 320, height: 50});
		expect(pickAdSize('phone', 360, 88)).toEqual({width: 320, height: 50});
	});

	it('is none on a screen too short or too narrow', () => {
		expect(pickAdSize('phone', 360, 87)).toBeNull();
		expect(pickAdSize('phone', 300, 138)).toBeNull();
		expect(pickAdSize('desktop', 372, 153)).toBeNull();
		expect(pickAdSize('desktop', 788, 90)).toBeNull();
	});

	it('follows the column between the modules on a computer', () => {
		expect(pickAdSize('desktop', 788, 232)).toEqual({width: 728, height: 90});
		expect(pickAdSize('desktop', 714, 107)).toEqual({width: 468, height: 60});
		expect(pickAdSize('desktop', 628, 142)).toEqual({width: 468, height: 60});
	});

	it('follows the width alone at the end of a page', () => {
		expect(pickAdSize('page', 1100, Infinity)).toEqual({width: 728, height: 90});
		expect(pickAdSize('page', 358, Infinity)).toEqual({width: 320, height: 100});
		expect(pickAdSize('page', 300, Infinity)).toBeNull();
	});
});

it('the account is the one in ads.txt, and no unit is used in two places', () => {
	expect(AD_CLIENT).toBe('ca-pub-9450540707401620');
	expect(new Set(Object.values(AD_UNITS)).size).toBe(3);
});

describe('pages with an ad', () => {
	it.each([
		'/help',
		'/help/',
		'/ranks',
		'/scramble',
		'/solves',
		'/sessions',
		'/solve/abc123',
		'/user/someone',
		'/trainer',
		'/trainer/modes',
		'/trainer/algorithms',
		'/trainer/algorithms/pll',
		'/trainer/sets',
		'/trainer/sets/x1y2',
		'/trainer/community',
		'/competitions',
		'/competitions/records',
		'/competitions/WC2027',
		'/competitions/WC2027/wca-live/333/1',
	])('%s', (path) => {
		expect(isAdPage(path)).toBe(true);
	});

	it.each([
		// The timer has its own place for it.
		'/',
		'/timer',
		'/login',
		'/signup',
		'/pro',
		'/redeem',
		'/privacy',
		'/terms',
		'/welcome',
		'/links',
		'/settings',
		'/settings/timer',
		'/account',
		'/stats',
		'/messages',
		'/rooms',
		'/rooms/abc',
		'/battle',
		'/battle/offline',
		'/trainer/algorithms/train',
		'/trainer/sets/x1y2/add',
		'/trainer/recognition',
		'/trainer/recognition/train',
		'/trainer/efficiency',
		'/trainer/oll-to-pll',
		'/trainer/csp-trace',
		'/competitions/WC2027/judge',
		'/competitions/WC2027/judge/staff',
		'/judge/approve',
		'/admin/users',
		'/some-new-page',
	])('not %s', (path) => {
		expect(isAdPage(path)).toBe(false);
	});
});
