// One-time move off English for visitors who were saved as 'en' before their language shipped.
// Pure: the SSR router (cookie + Accept-Language) and the client (localStorage + navigator /
// device language) call the same rule, so the server-rendered page and hydration agree.

import { SupportedLanguage, pickSupportedLanguage } from './i18n_language';

/**
 * The languages added in December 2026. Before then a browser preferring one of them fell back
 * to English and had 'en' saved for a year, without ever being able to pick its own language.
 */
export const LANGUAGES_ADDED_2026_12: readonly SupportedLanguage[] = [
	'de', 'fr', 'it', 'pt', 'pl', 'nl', 'uk', 'vi', 'id', 'ms', 'th', 'ja', 'ko', 'hi', 'fil', 'cs', 'ro', 'hu',
];

/**
 * Cookie (server) and localStorage key (client) that record the rule ran for this browser, so
 * it never runs twice. Value: the language it moved to, or NO_LANGUAGE_SWITCH.
 */
export const LANGUAGE_SWITCH_KEY = 'zkt_lang_switch';
export const NO_LANGUAGE_SWITCH = '0';

/**
 * The language to move to, or null to leave things as they are. Only a saved 'en' moves, and
 * only when the browser's first shipped language is one that could not be picked before:
 * someone with a Turkish browser and 'en' saved chose English on purpose.
 */
export function pickLanguageSwitch(
	saved: string | null | undefined,
	preferredTags: readonly (string | null | undefined)[]
): SupportedLanguage | null {
	if (saved !== 'en') return null;
	const preferred = pickSupportedLanguage(preferredTags);
	return preferred && LANGUAGES_ADDED_2026_12.includes(preferred) ? preferred : null;
}

/** A recorded switch (cookie or localStorage value) back to its language, or null. */
export function parseLanguageSwitch(value: string | null | undefined): SupportedLanguage | null {
	return LANGUAGES_ADDED_2026_12.find((lang) => lang === value) || null;
}
