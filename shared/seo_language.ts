// Crawlable addresses for the translations of a page.
//
// The language used to live only in the zkt_language cookie, so every page had one
// URL and search engines, which send no cookie and usually no Accept-Language, only
// ever saw the English version: the Turkish, Spanish, Russian and Chinese pages were
// never indexed. Now `?lang=tr` pins a page to a language. The SSR router renders that
// language, hreflang links tie the versions together, and the sitemap lists each one.
//
// The fallback language keeps the bare path, so every URL indexed before stays the
// canonical address of the English page.
//
// Pure: imported by the SSR router, the sitemap job and the client header.

import {FALLBACK_LANGUAGE, LANGUAGE_INFO, SUPPORTED_LANGUAGES, SupportedLanguage, matchSupportedLanguage} from './i18n_language';

export const LANGUAGE_QUERY_PARAM = 'lang';

/** `?lang=` value of a request, or null when absent or not a language we ship. */
export function languageFromQuery(value: unknown): SupportedLanguage | null {
	return typeof value === 'string' ? matchSupportedLanguage(value) : null;
}

/** Address of `path` (no query) in `lang`. */
export function localizedPath(path: string, lang: SupportedLanguage): string {
	// The timer is the site root on the web and /timer 301s to it (router.tsx), so "/" is
	// its address: search engines drop canonical and hreflang targets that redirect.
	const target = path === '/timer' ? '/' : path;
	return lang === FALLBACK_LANGUAGE ? target : `${target}?${LANGUAGE_QUERY_PARAM}=${lang}`;
}

/**
 * Pages whose body is one person's or one competition's data, the same in every language:
 * a cuber profile and a WCA competition's main page. They keep one address (the bare path)
 * as canonical and get no hreflang. With 23 language links each, every profile and
 * competition was 23 URLs to Google, which crawled the copies, indexed none of them and spent
 * its crawl time there instead of on the trainer and timer translations.
 */
export function isSingleLanguagePath(path: string): boolean {
	return /^\/user\/[^/]+\/?$/.test(path) || /^\/competitions\/(?!records\/?$)[^/]+\/?$/.test(path);
}

export interface LanguageAlternate {
	hrefLang: string;
	path: string;
}

/** One hreflang alternate per shipped language, plus x-default on the fallback language. */
export function languageAlternates(path: string): LanguageAlternate[] {
	return [
		...SUPPORTED_LANGUAGES.map((lang) => ({hrefLang: LANGUAGE_INFO[lang].hreflang, path: localizedPath(path, lang)})),
		{hrefLang: 'x-default', path: localizedPath(path, FALLBACK_LANGUAGE)},
	];
}
