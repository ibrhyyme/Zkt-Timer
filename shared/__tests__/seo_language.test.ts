import {isSingleLanguagePath, languageAlternates, languageFromQuery, localizedPath} from '../seo_language';

describe('localizedPath', () => {
	it('keeps the bare path for the fallback language', () => {
		expect(localizedPath('/trainer', 'en')).toBe('/trainer');
	});

	it('pins other languages with ?lang=', () => {
		expect(localizedPath('/trainer', 'tr')).toBe('/trainer?lang=tr');
		expect(localizedPath('/trainer/algorithms', 'zh')).toBe('/trainer/algorithms?lang=zh');
	});

	it('gives the timer the root as its address (/timer 301s there), and keeps /welcome its own page', () => {
		expect(localizedPath('/', 'en')).toBe('/');
		expect(localizedPath('/', 'tr')).toBe('/?lang=tr');
		expect(localizedPath('/timer', 'en')).toBe('/');
		expect(localizedPath('/timer', 'tr')).toBe('/?lang=tr');
		expect(localizedPath('/welcome', 'en')).toBe('/welcome');
		expect(localizedPath('/welcome', 'tr')).toBe('/welcome?lang=tr');
	});
});

describe('languageAlternates', () => {
	it('lists every shipped language once plus x-default on English', () => {
		const alternates = languageAlternates('/timer');
		expect(alternates.map((a) => a.hrefLang)).toEqual([
			'tr', 'en', 'es', 'ru', 'zh-Hans',
			'de', 'fr', 'it', 'pt', 'pl', 'nl', 'uk', 'vi', 'id', 'ms', 'th', 'ja', 'ko', 'hi', 'tl', 'cs', 'ro', 'hu',
			'x-default',
		]);
		expect(alternates.find((a) => a.hrefLang === 'x-default')?.path).toBe('/');
		expect(alternates.find((a) => a.hrefLang === 'tr')?.path).toBe('/?lang=tr');
	});
});

describe('languageFromQuery', () => {
	it('accepts shipped languages only', () => {
		expect(languageFromQuery('tr')).toBe('tr');
		expect(languageFromQuery('TR')).toBe('tr');
		expect(languageFromQuery('de')).toBe('de');
		expect(languageFromQuery('sv')).toBeNull();
		expect(languageFromQuery(['tr', 'en'])).toBeNull();
		expect(languageFromQuery(undefined)).toBeNull();
	});
});

describe('isSingleLanguagePath', () => {
	it('covers a profile and a competition main page', () => {
		expect(isSingleLanguagePath('/user/ibrhyyme')).toBe(true);
		expect(isSingleLanguagePath('/competitions/WC2025')).toBe(true);
	});

	it('keeps lists and every other page translated', () => {
		for (const path of ['/competitions', '/competitions/records', '/timer', '/trainer/algorithms/oll', '/user']) {
			expect(isSingleLanguagePath(path)).toBe(false);
		}
	});
});
