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
		{path: '/'},
		{path: '/welcome'},
		{path: '/timer', redirect: '/'},
		{path: '/settings'},
		{path: '/user/:username'},
		{path: '/stats', restricted: true},
		{path: '/trainer/recognition'},
		{path: '/trainer/csp-trace'},
		{path: '/camera-link'},
	],
}));

import {getDefaultSiteMapUrls} from '../sitemap';
import {SUPPORTED_LANGUAGES} from '../../../shared/i18n_language';

const at = (path: string, lang: string) => `https://zktimer.app${path}${lang === 'en' ? '' : `?lang=${lang}`}`;

describe('site sitemap languages', () => {
	const prevBase = process.env.BASE_URI;
	beforeAll(() => {
		process.env.BASE_URI = 'https://zktimer.app';
	});
	afterAll(() => {
		process.env.BASE_URI = prevBase;
	});

	it('lists the timer once per language at the root, without the redirected /timer and /welcome', () => {
		const locations = getDefaultSiteMapUrls().map((u) => u.location);
		expect(locations).toEqual([
			...SUPPORTED_LANGUAGES.map((lang) => at('/', lang)),
		]);
		expect(locations).toContain('https://zktimer.app/?lang=de');
		expect(locations.some((l) => l.includes('/welcome'))).toBe(false);
	});

	it('gives each entry the full hreflang set with x-default on English', () => {
		const timer = getDefaultSiteMapUrls().find((u) => u.location === 'https://zktimer.app/?lang=tr');
		expect(timer?.alternates).toHaveLength(SUPPORTED_LANGUAGES.length + 1);
		expect(timer?.alternates?.slice(0, 5)).toEqual([
			{hrefLang: 'tr', location: 'https://zktimer.app/?lang=tr'},
			{hrefLang: 'en', location: 'https://zktimer.app/'},
			{hrefLang: 'es', location: 'https://zktimer.app/?lang=es'},
			{hrefLang: 'ru', location: 'https://zktimer.app/?lang=ru'},
			{hrefLang: 'zh-Hans', location: 'https://zktimer.app/?lang=zh'},
		]);
		expect(timer?.alternates).toContainEqual({hrefLang: 'de', location: 'https://zktimer.app/?lang=de'});
		expect(timer?.alternates).toContainEqual({hrefLang: 'pt', location: 'https://zktimer.app/?lang=pt'});
		// Filipino is announced as Tagalog, the ISO 639-1 code Google's hreflang takes.
		expect(timer?.alternates).toContainEqual({hrefLang: 'tl', location: 'https://zktimer.app/?lang=fil'});
		expect(timer?.alternates?.[SUPPORTED_LANGUAGES.length]).toEqual({hrefLang: 'x-default', location: 'https://zktimer.app/'});
	});
});
