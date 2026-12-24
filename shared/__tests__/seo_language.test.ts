import {isSingleLanguagePath, languageAlternates, languageFromQuery, localizedPath, menuPath} from '../seo_language';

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

	it('gives the trainer hub\'s second screen the hub as its address', () => {
		expect(localizedPath('/trainer/modes', 'en')).toBe('/trainer');
		expect(localizedPath('/trainer/modes', 'tr')).toBe('/trainer?lang=tr');
	});
});

describe('menuPath', () => {
	it('keeps the menu in the language of a translated address', () => {
		expect(menuPath('/trainer', '?lang=tr', 'tr')).toBe('/trainer?lang=tr');
		expect(menuPath('/', '?utm=x&lang=de', 'de')).toBe('/?lang=de');
	});

	it('leaves links bare when the language came from the cookie', () => {
		expect(menuPath('/trainer', '', 'tr')).toBe('/trainer');
		expect(menuPath('/timer', '', 'tr')).toBe('/timer');
		expect(menuPath('/trainer', '?mode=smart', 'tr')).toBe('/trainer');
		expect(menuPath('/trainer', '?lang=sv', 'en')).toBe('/trainer');
	});

	it('follows the language on screen once the visitor picked another', () => {
		expect(menuPath('/trainer', '?lang=tr', 'de')).toBe('/trainer?lang=de');
		expect(menuPath('/trainer', '?lang=tr', 'en')).toBe('/trainer');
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
