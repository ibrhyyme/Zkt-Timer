// Language negotiation shared by the SSR router and the client i18n bootstrap.
// Pure: no browser or Node APIs, so both sides pick a language the same way.

// The first five are written by hand; the rest are filled by scripts/translate-locale.mjs
// (i18n-translation skill).
export const SUPPORTED_LANGUAGES = [
	'tr', 'en', 'es', 'ru', 'zh',
	'de', 'fr', 'it', 'pt', 'pl', 'nl', 'uk', 'vi', 'id', 'ms', 'th', 'ja', 'ko', 'hi', 'fil', 'cs', 'ro', 'hu',
] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/** Used when none of the visitor's languages is one we ship. Must match i18next `fallbackLng`. */
export const FALLBACK_LANGUAGE: SupportedLanguage = 'en';

export interface LanguageInfo {
	/** The language's own name, shown in the pickers. */
	nativeName: string;
	/** ISO country code of the flag, also the market (GIF search region). */
	country: string;
	/** BCP 47 locale for Intl and dates. */
	locale: string;
	/** og:locale value. */
	ogLocale: string;
	/** hreflang value (ISO 639-1 where one exists). */
	hreflang: string;
}

export const LANGUAGE_INFO: Record<SupportedLanguage, LanguageInfo> = {
	tr: {nativeName: 'Türkçe', country: 'tr', locale: 'tr-TR', ogLocale: 'tr_TR', hreflang: 'tr'},
	en: {nativeName: 'English', country: 'us', locale: 'en-US', ogLocale: 'en_US', hreflang: 'en'},
	es: {nativeName: 'Español', country: 'es', locale: 'es-ES', ogLocale: 'es_ES', hreflang: 'es'},
	ru: {nativeName: 'Русский', country: 'ru', locale: 'ru-RU', ogLocale: 'ru_RU', hreflang: 'ru'},
	// The Chinese translation is Simplified.
	zh: {nativeName: '中文', country: 'cn', locale: 'zh-CN', ogLocale: 'zh_CN', hreflang: 'zh-Hans'},
	de: {nativeName: 'Deutsch', country: 'de', locale: 'de-DE', ogLocale: 'de_DE', hreflang: 'de'},
	fr: {nativeName: 'Français', country: 'fr', locale: 'fr-FR', ogLocale: 'fr_FR', hreflang: 'fr'},
	it: {nativeName: 'Italiano', country: 'it', locale: 'it-IT', ogLocale: 'it_IT', hreflang: 'it'},
	// Written in Brazilian Portuguese; plain "pt" so Portugal gets it too rather than English.
	pt: {nativeName: 'Português', country: 'br', locale: 'pt-BR', ogLocale: 'pt_BR', hreflang: 'pt'},
	pl: {nativeName: 'Polski', country: 'pl', locale: 'pl-PL', ogLocale: 'pl_PL', hreflang: 'pl'},
	nl: {nativeName: 'Nederlands', country: 'nl', locale: 'nl-NL', ogLocale: 'nl_NL', hreflang: 'nl'},
	uk: {nativeName: 'Українська', country: 'ua', locale: 'uk-UA', ogLocale: 'uk_UA', hreflang: 'uk'},
	vi: {nativeName: 'Tiếng Việt', country: 'vn', locale: 'vi-VN', ogLocale: 'vi_VN', hreflang: 'vi'},
	id: {nativeName: 'Bahasa Indonesia', country: 'id', locale: 'id-ID', ogLocale: 'id_ID', hreflang: 'id'},
	ms: {nativeName: 'Bahasa Melayu', country: 'my', locale: 'ms-MY', ogLocale: 'ms_MY', hreflang: 'ms'},
	th: {nativeName: 'ไทย', country: 'th', locale: 'th-TH', ogLocale: 'th_TH', hreflang: 'th'},
	ja: {nativeName: '日本語', country: 'jp', locale: 'ja-JP', ogLocale: 'ja_JP', hreflang: 'ja'},
	ko: {nativeName: '한국어', country: 'kr', locale: 'ko-KR', ogLocale: 'ko_KR', hreflang: 'ko'},
	hi: {nativeName: 'हिन्दी', country: 'in', locale: 'hi-IN', ogLocale: 'hi_IN', hreflang: 'hi'},
	// Filipino has no ISO 639-1 code; Google's hreflang takes 639-1, and Tagalog ("tl") is its base.
	fil: {nativeName: 'Filipino', country: 'ph', locale: 'fil-PH', ogLocale: 'tl_PH', hreflang: 'tl'},
	cs: {nativeName: 'Čeština', country: 'cz', locale: 'cs-CZ', ogLocale: 'cs_CZ', hreflang: 'cs'},
	ro: {nativeName: 'Română', country: 'ro', locale: 'ro-RO', ogLocale: 'ro_RO', hreflang: 'ro'},
	hu: {nativeName: 'Magyar', country: 'hu', locale: 'hu-HU', ogLocale: 'hu_HU', hreflang: 'hu'},
};

// Older codes some systems still send: Android before API 34 reports Indonesian as "in",
// and Tagalog ("tl") is the base of Filipino.
const LANGUAGE_ALIASES: Record<string, SupportedLanguage> = {in: 'id', tl: 'fil'};

/**
 * Address of a language file the client fetches (every language but the bundled fallback,
 * written by esbuild.js). `?v=` follows the release like app.min.js.
 */
export function localeFileUrl(language: string, version: string): string {
	return `/dist/locales/${language}.json?v=${encodeURIComponent(version)}`;
}

/** Maps one BCP 47 tag ("tr-TR", "zh_Hans_CN", "EN") to a shipped language, or null. */
export function matchSupportedLanguage(tag: string | null | undefined): SupportedLanguage | null {
	if (!tag || typeof tag !== 'string') return null;
	const primary = tag.trim().toLowerCase().split(/[-_]/)[0];
	if ((SUPPORTED_LANGUAGES as readonly string[]).includes(primary)) return primary as SupportedLanguage;
	return LANGUAGE_ALIASES[primary] || null;
}

/** Languages an admin writes to members in (owner, 2026-12-31): Turkish, and English for everyone else. */
export const ADMIN_MESSAGE_LANGUAGES = ['tr', 'en'] as const;

export function adminMessageLanguage(tag: string | null | undefined): (typeof ADMIN_MESSAGE_LANGUAGES)[number] {
	return matchSupportedLanguage(tag) === 'tr' ? 'tr' : 'en';
}

/** First shipped language in a preference-ordered list of tags, or null when none matches. */
export function pickSupportedLanguage(tags: readonly (string | null | undefined)[]): SupportedLanguage | null {
	for (const tag of tags || []) {
		const match = matchSupportedLanguage(tag);
		if (match) return match;
	}
	return null;
}

/**
 * Accept-Language header to tags ordered by preference (q value high to low, header order on ties).
 * Tags with q=0 are dropped: the client said it does not want them.
 */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
	if (!header || typeof header !== 'string') return [];

	const entries: {tag: string; q: number; index: number}[] = [];
	header.split(',').forEach((part, index) => {
		const [rawTag, ...params] = part.trim().split(';');
		const tag = rawTag.trim();
		if (!tag || tag === '*') return;

		let q = 1;
		for (const param of params) {
			const [key, value] = param.trim().split('=');
			if (key?.trim().toLowerCase() === 'q') {
				const parsed = parseFloat(value);
				q = Number.isFinite(parsed) ? parsed : 0;
			}
		}
		if (q <= 0) return;
		entries.push({tag, q, index});
	});

	entries.sort((a, b) => b.q - a.q || a.index - b.index);
	return entries.map((e) => e.tag);
}
