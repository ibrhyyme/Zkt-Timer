jest.mock('../redis', () => ({
	acquireRedisLock: jest.fn(),
	createRedisKey: () => 'k',
	RedisNamespace: {SITEMAP: 'sitemap'},
}));
jest.mock('../storage', () => ({uploadObject: jest.fn()}));
jest.mock('../logger', () => ({logger: {warn: jest.fn(), info: jest.fn(), error: jest.fn()}}));
jest.mock('../../database', () => ({getPrisma: () => ({})}));
jest.mock('../../models/site_config', () => ({getSiteConfig: jest.fn()}));
jest.mock('../../../client/components/layout/Routes', () => ({
	routes: [
		{path: '/trainer/algorithms/train'},
		{path: '/trainer/algorithms/sets', redirect: '/trainer/sets'},
		{path: '/trainer/algorithms/:category'},
		{path: '/trainer/algorithms'},
		{path: '/trainer/modes'},
		{path: '/trainer/sets'},
		{path: '/trainer/sets/:code'},
		{path: '/trainer'},
		{path: '/judge/approve'},
		{path: '/native-migrate'},
		{path: '/links'},
		{path: '/solves'},
		{path: '/redeem'},
		{path: '/help'},
	],
}));

import {getDefaultSiteMapUrls} from '../sitemap';
import {SUPPORTED_LANGUAGES} from '../../../shared/i18n_language';

describe('site sitemap trainer categories', () => {
	const prevBase = process.env.BASE_URI;
	beforeAll(() => {
		process.env.BASE_URI = 'https://zktimer.app';
	});
	afterAll(() => {
		process.env.BASE_URI = prevBase;
	});

	const englishPaths = () =>
		getDefaultSiteMapUrls(false, ['oll', '2x2-cll'])
			.map((u) => u.location.replace('https://zktimer.app', ''))
			.filter((path) => !path.includes('?lang='));

	it('lists one page per served category next to the catalog, nothing for study or sets', () => {
		expect(englishPaths()).toEqual(['/trainer/algorithms/oll', '/trainer/algorithms/2x2-cll', '/trainer/algorithms', '/trainer', '/help']);
	});

	it('gives a category page its translations and hreflang set', () => {
		const tr = getDefaultSiteMapUrls(false, ['oll']).find((u) => u.location === 'https://zktimer.app/trainer/algorithms/oll?lang=tr');
		expect(tr?.alternates).toContainEqual({hrefLang: 'x-default', location: 'https://zktimer.app/trainer/algorithms/oll'});
		expect(tr?.alternates).toHaveLength(SUPPORTED_LANGUAGES.length + 1);
	});

	it('lists the hub once, with its own priority, although /trainer/modes comes first in the routes', () => {
		const hub = getDefaultSiteMapUrls(false, []).filter((u) => u.location === 'https://zktimer.app/trainer');
		expect(hub).toHaveLength(1);
		expect(hub[0]).toMatchObject({priority: 0.9, changeFrequency: 'daily'});
	});

	it('leaves out the gift code page, the judge tool, the native data bridge, the link-in-bio page and the solve history', () => {
		const paths = englishPaths();
		expect(paths).not.toContain('/judge/approve');
		expect(paths).not.toContain('/native-migrate');
		expect(paths).not.toContain('/links');
		expect(paths).not.toContain('/solves');
		expect(paths).not.toContain('/redeem');
	});
});
