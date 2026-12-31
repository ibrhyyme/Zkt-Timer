const getSiteConfig = jest.fn();
jest.mock('../../models/site_config', () => ({getSiteConfig: () => getSiteConfig()}));
jest.mock('../logger', () => ({logger: {warn: jest.fn()}}));

import {guestAdsHandler} from '../../api/guest_ads';
import {guestAdsAllowed} from '../guest_ads';

function request({country = 'PH', cookies = {zkt_language: 'en'}, isWebView = false}: any = {}): any {
	return {headers: country ? {'cf-ipcountry': country} : {}, cookies, isWebView};
}

beforeEach(() => {
	getSiteConfig.mockReset();
	getSiteConfig.mockResolvedValue({guest_ads_enabled: true, maintenance_mode: false});
});

describe('guestAdsAllowed', () => {
	it('lets a signed-out visitor in an open country see the ad', async () => {
		expect(await guestAdsAllowed(request())).toBe(true);
	});

	it.each([
		['the app', {isWebView: true}],
		['a session cookie, valid or not', {cookies: {zkt_language: 'en', session: 'expired'}}],
		['the Vietnamese page', {cookies: {zkt_language: 'vi'}}],
		['a language that is not known', {cookies: {}}],
		['a country Cloudflare did not name', {country: ''}],
		['an unknown country', {country: 'XX'}],
		['Tor', {country: 'T1'}],
	])('says no to %s', async (_name, options) => {
		expect(await guestAdsAllowed(request(options))).toBe(false);
	});

	it.each(['TR', 'DE', 'FR', 'IS', 'LI', 'NO', 'GB', 'CH', 'RE', 'GI'])('says no in %s', async (country) => {
		expect(await guestAdsAllowed(request({country}))).toBe(false);
	});

	it.each([
		['the switch is off', {guest_ads_enabled: false}],
		['the config was cached before the switch existed', {}],
		['the site is in maintenance', {guest_ads_enabled: true, maintenance_mode: true}],
	])('says no while %s', async (_name, config) => {
		getSiteConfig.mockResolvedValue(config);
		expect(await guestAdsAllowed(request())).toBe(false);
	});

	it('says no when the config cannot be read', async () => {
		getSiteConfig.mockRejectedValue(new Error('redis down'));
		expect(await guestAdsAllowed(request())).toBe(false);
	});
});

describe('/api/guest-ads', () => {
	it('answers yes or no and is never stored', async () => {
		const res: any = {setHeader: jest.fn(), json: jest.fn()};
		await guestAdsHandler(request({country: 'TR'}), res);
		expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
		expect(res.json).toHaveBeenCalledWith({allowed: false});
	});
});
