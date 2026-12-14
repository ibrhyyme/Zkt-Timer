// Store listing guard: the fastlane text and screenshots that `fastlane listing` uploads.
// The Terms of Use link is not optional: App Review rejected 2.0.31 (Guideline 3.1.2)
// when a rewrite of the descriptions dropped it. Apps with auto-renewable subscriptions
// must carry a working Terms of Use (EULA) link in every App Store localization.
import * as fs from 'fs';
import * as path from 'path';
import {SUPPORTED_LANGUAGES} from '../../shared/i18n_language';

const ROOT = path.resolve(__dirname, '../..');
const IOS_METADATA = path.join(ROOT, 'ios/App/fastlane/metadata');
const IOS_SCREENSHOTS = path.join(ROOT, 'ios/App/fastlane/screenshots');
const PLAY_METADATA = path.join(ROOT, 'android/fastlane/metadata/android');
const TERMS_URL = 'https://zktimer.app/terms';

// Store locale per app language. App Store Connect has no Filipino, so fil is Play only.
const STORE_LOCALES: Record<string, {ios: string | null; play: string}> = {
	tr: {ios: 'tr', play: 'tr-TR'}, en: {ios: 'en-US', play: 'en-US'}, es: {ios: 'es-ES', play: 'es-ES'},
	ru: {ios: 'ru', play: 'ru-RU'}, zh: {ios: 'zh-Hans', play: 'zh-CN'}, de: {ios: 'de-DE', play: 'de-DE'},
	fr: {ios: 'fr-FR', play: 'fr-FR'}, it: {ios: 'it', play: 'it-IT'}, pt: {ios: 'pt-BR', play: 'pt-BR'},
	pl: {ios: 'pl', play: 'pl-PL'}, nl: {ios: 'nl-NL', play: 'nl-NL'}, uk: {ios: 'uk', play: 'uk'},
	vi: {ios: 'vi', play: 'vi'}, id: {ios: 'id', play: 'id'}, ms: {ios: 'ms', play: 'ms-MY'},
	th: {ios: 'th', play: 'th'}, ja: {ios: 'ja', play: 'ja-JP'}, ko: {ios: 'ko', play: 'ko-KR'},
	hi: {ios: 'hi', play: 'hi-IN'}, fil: {ios: null, play: 'fil'}, cs: {ios: 'cs', play: 'cs-CZ'},
	ro: {ios: 'ro', play: 'ro'}, hu: {ios: 'hu', play: 'hu-HU'},
};
// Locales without their own images borrow this one's at upload time (both Fastfiles).
const IMAGE_FALLBACK = 'en-US';
// App Store Connect languages (fastlane 2.242 FastlaneCore::Languages::ALL_LANGUAGES).
const ASC_LANGUAGES = `ar-SA bn-BD ca cs da de-DE el en-AU en-CA en-GB en-US es-ES es-MX fi fr-CA fr-FR gu-IN he hi hr hu
id it ja kn-IN ko ml-IN mr-IN ms nl-NL no or-IN pa-IN pl pt-BR pt-PT ro ru sk sl-SI sv ta-IN te-IN th tr uk ur-PK vi
zh-Hans zh-Hant`.split(/\s+/);

/** LISTING_ALIASES from the iOS Fastfile: folder -> extra App Store locales it also writes. */
function listingAliases(): Record<string, string[]> {
	const fastfile = read(ROOT, 'ios/App/fastlane/Fastfile');
	const block = fastfile.match(/LISTING_ALIASES = \{([\s\S]*?)\}\.freeze/);
	if (!block) throw new Error('LISTING_ALIASES not found in the iOS Fastfile');
	const aliases: Record<string, string[]> = {};
	for (const [, from, to] of block[1].matchAll(/"([^"]+)" => %w\[([^\]]*)\]/g)) aliases[from] = to.trim().split(/\s+/);
	return aliases;
}

const dirs = (root: string) =>
	fs.readdirSync(root).filter((name) => fs.statSync(path.join(root, name)).isDirectory());
const read = (...parts: string[]) => fs.readFileSync(path.join(...parts), 'utf8');
const chars = (text: string) => Array.from(text).length;
const words = (text: string) =>
	text
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);

describe('App Store listing', () => {
	const locales = dirs(IOS_METADATA);

	it('has a locale for every app language', () => {
		expect(Object.keys(STORE_LOCALES).sort()).toEqual([...SUPPORTED_LANGUAGES].sort());
		const expected = Object.values(STORE_LOCALES).flatMap((l) => (l.ios ? [l.ios] : []));
		expect(locales.sort()).toEqual(expected.sort());
	});

	it('has the fallback screenshot set for locales without their own', () => {
		expect(dirs(IOS_SCREENSHOTS)).toContain(IMAGE_FALLBACK);
	});

	it('uses App Store Connect language codes', () => {
		expect(locales.filter((l) => !ASC_LANGUAGES.includes(l))).toEqual([]);
	});

	it('writes listing aliases from a folder to locales that have none of their own', () => {
		// A folder for an alias target would be overwritten by the alias (en-GB by en-US).
		const aliases = listingAliases();
		expect(Object.keys(aliases).length).toBeGreaterThan(0);
		for (const [from, targets] of Object.entries(aliases)) {
			expect(locales).toContain(from);
			for (const target of targets) {
				expect(ASC_LANGUAGES).toContain(target);
				expect(locales).not.toContain(target);
				expect(dirs(IOS_SCREENSHOTS)).not.toContain(target);
			}
		}
	});

	describe.each(locales)('%s', (locale) => {
		const field = (name: string) => read(IOS_METADATA, locale, `${name}.txt`);

		it('links the Terms of Use in the description', () => {
			expect(field('description')).toContain(TERMS_URL);
		});

		it('stays within the field limits', () => {
			expect(chars(field('name'))).toBeLessThanOrEqual(30);
			expect(chars(field('subtitle'))).toBeLessThanOrEqual(30);
			expect(chars(field('promotional_text'))).toBeLessThanOrEqual(170);
			expect(chars(field('description'))).toBeLessThanOrEqual(4000);
			expect(field('release_notes').trim()).not.toBe('');
		});

		it('writes keywords as a comma list within 100 bytes', () => {
			const keywords = field('keywords');
			expect(Buffer.byteLength(keywords, 'utf8')).toBeLessThanOrEqual(100);
			expect(keywords).not.toMatch(/,\s|\s,/);
		});

		it('does not repeat name or subtitle words in the keywords', () => {
			const taken = new Set([...words(field('name')), ...words(field('subtitle'))]);
			const repeated = field('keywords')
				.toLowerCase()
				.split(',')
				.filter((keyword) => taken.has(keyword));
			expect(repeated).toEqual([]);
		});
	});

	describe.each(dirs(IOS_SCREENSHOTS))('%s screenshots', (locale) => {
		it('pairs every iPhone screenshot with an iPad one', () => {
			const files = fs.readdirSync(path.join(IOS_SCREENSHOTS, locale));
			const iphone = files.filter((f) => f.endsWith('_iphone67.png')).length;
			const ipad = files.filter((f) => f.endsWith('_ipadPro129.png')).length;
			expect(iphone).toBeGreaterThan(0);
			expect(iphone).toBeLessThanOrEqual(10);
			expect(ipad).toBe(iphone);
		});
	});
});

describe('Google Play listing', () => {
	it('has a locale for every app language', () => {
		const expected = Object.values(STORE_LOCALES).map((l) => l.play);
		expect(dirs(PLAY_METADATA).sort()).toEqual(expected.sort());
	});

	it('keeps the fallback images in place', () => {
		expect(fs.existsSync(path.join(PLAY_METADATA, IMAGE_FALLBACK, 'images'))).toBe(true);
	});

	describe.each(dirs(PLAY_METADATA))('%s', (locale) => {
		const field = (name: string) => read(PLAY_METADATA, locale, `${name}.txt`);
		// A text-only locale uploads the fallback locale's images.
		const images = fs.existsSync(path.join(PLAY_METADATA, locale, 'images')) ? locale : IMAGE_FALLBACK;

		it('stays within the field limits', () => {
			expect(chars(field('title'))).toBeLessThanOrEqual(30);
			expect(chars(field('short_description'))).toBeLessThanOrEqual(80);
			expect(chars(field('full_description'))).toBeLessThanOrEqual(4000);
		});

		it('has 4 to 8 phone screenshots', () => {
			// Fewer than 4 (at 1080px or more) drops the app out of Play's recommendation formats.
			const shots = fs
				.readdirSync(path.join(PLAY_METADATA, images, 'images/phoneScreenshots'))
				.filter((f) => f.endsWith('.png'));
			expect(shots.length).toBeGreaterThanOrEqual(4);
			expect(shots.length).toBeLessThanOrEqual(8);
		});

		it('has a 1024x500 feature graphic without alpha', () => {
			// Play rejects any other size and any PNG with an alpha channel.
			const png = fs.readFileSync(path.join(PLAY_METADATA, images, 'images/featureGraphic.png'));
			expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1024, 500]);
			expect(png[25]).toBe(2); // IHDR colour type 2 = truecolour RGB
		});
	});
});
