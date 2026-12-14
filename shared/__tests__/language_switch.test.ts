import {parseAcceptLanguage, SUPPORTED_LANGUAGES} from '../i18n_language';
import {LANGUAGES_ADDED_2026_12, parseLanguageSwitch, pickLanguageSwitch} from '../language_switch';

describe('pickLanguageSwitch', () => {
	it('moves a saved English visitor to a newly added browser language', () => {
		expect(pickLanguageSwitch('en', parseAcceptLanguage('vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7'))).toBe('vi');
		expect(pickLanguageSwitch('en', ['ms-MY', 'en'])).toBe('ms');
		// Older codes some systems send for Indonesian and Filipino.
		expect(pickLanguageSwitch('en', ['in-ID'])).toBe('id');
		expect(pickLanguageSwitch('en', ['tl-PH', 'en'])).toBe('fil');
	});

	it('skips languages we do not ship to reach the first shipped one', () => {
		expect(pickLanguageSwitch('en', ['sv-SE', 'de-DE', 'en'])).toBe('de');
	});

	it('leaves a browser whose first shipped language could already be picked', () => {
		// Turkish browser, English saved: chosen on purpose.
		expect(pickLanguageSwitch('en', ['tr-TR', 'en'])).toBeNull();
		expect(pickLanguageSwitch('en', ['es', 'vi'])).toBeNull();
		expect(pickLanguageSwitch('en', ['zh-CN'])).toBeNull();
		// English first: nothing to fix.
		expect(pickLanguageSwitch('en', ['en-US', 'vi'])).toBeNull();
	});

	it('only moves a saved English', () => {
		expect(pickLanguageSwitch('tr', ['vi'])).toBeNull();
		expect(pickLanguageSwitch('vi', ['ja'])).toBeNull();
		expect(pickLanguageSwitch(null, ['vi'])).toBeNull();
		expect(pickLanguageSwitch(undefined, ['vi'])).toBeNull();
	});

	it('does nothing without a shipped browser language', () => {
		expect(pickLanguageSwitch('en', [])).toBeNull();
		expect(pickLanguageSwitch('en', parseAcceptLanguage(undefined))).toBeNull();
		expect(pickLanguageSwitch('en', ['sv-SE', null, ''])).toBeNull();
	});
});

describe('LANGUAGES_ADDED_2026_12', () => {
	it('is the shipped list minus the five languages that existed before', () => {
		const before = ['tr', 'en', 'es', 'ru', 'zh'];
		expect([...LANGUAGES_ADDED_2026_12].sort()).toEqual(SUPPORTED_LANGUAGES.filter((l) => !before.includes(l)).sort());
	});
});

describe('parseLanguageSwitch', () => {
	it('reads back a recorded switch and nothing else', () => {
		expect(parseLanguageSwitch('vi')).toBe('vi');
		expect(parseLanguageSwitch('0')).toBeNull();
		expect(parseLanguageSwitch('en')).toBeNull();
		expect(parseLanguageSwitch('tr')).toBeNull();
		expect(parseLanguageSwitch(undefined)).toBeNull();
	});
});
