import {
	LANGUAGE_SWITCH_KEY,
	NO_LANGUAGE_SWITCH,
	parseLanguageSwitch,
	pickLanguageSwitch,
} from '../../shared/language_switch';
import { SupportedLanguage } from '../../shared/i18n_language';

/** Set when a switch happened; the timer shows its card once and clears it. */
export const LANGUAGE_SWITCH_NOTICE_KEY = 'zkt_lang_switch_notice';

const LANGUAGE_KEY = 'zkt_language';
const ONE_YEAR_S = 31536000;

function readCookie(name: string): string | null {
	const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
	return match ? decodeURIComponent(match[1]) : null;
}

/**
 * The client half of the one-time move off English (shared/language_switch.ts), run before
 * i18next reads the saved language. On the web the SSR router decided first, while rendering
 * this page, and the client follows its cookie so hydration matches; the rule itself only runs
 * here when no server has seen this browser (the native app). Returns the language it moved
 * to, already saved, or null.
 */
export function settleLanguageSwitch(
	queryLanguage: string | null,
	preferredTags: readonly (string | null | undefined)[]
): SupportedLanguage | null {
	try {
		if (localStorage.getItem(LANGUAGE_SWITCH_KEY) !== null) return null;

		let switchTo: SupportedLanguage | null = null;
		const fromServer = readCookie(LANGUAGE_SWITCH_KEY);
		if (queryLanguage) {
			// A ?lang= address picked the language on purpose.
		} else if (fromServer !== null) {
			// Followed only while the server's language is still the one in use: the user may
			// have picked English since, and only localStorage was cleared.
			const target = parseLanguageSwitch(fromServer);
			switchTo = target && readCookie(LANGUAGE_KEY) === target ? target : null;
		} else {
			switchTo = pickLanguageSwitch(localStorage.getItem(LANGUAGE_KEY) ?? readCookie(LANGUAGE_KEY), preferredTags);
		}

		const record = switchTo || NO_LANGUAGE_SWITCH;
		localStorage.setItem(LANGUAGE_SWITCH_KEY, record);
		document.cookie = `${LANGUAGE_SWITCH_KEY}=${record};path=/;max-age=${ONE_YEAR_S}`;
		if (switchTo) {
			localStorage.setItem(LANGUAGE_KEY, switchTo);
			localStorage.setItem(LANGUAGE_SWITCH_NOTICE_KEY, switchTo);
		}
		return switchTo;
	} catch (e) {
		// Storage blocked: nothing can be remembered, so leave the language alone.
		return null;
	}
}

/** The language a switch moved to whose card has not been shown yet. */
export function readLanguageSwitchNotice(): SupportedLanguage | null {
	try {
		return parseLanguageSwitch(localStorage.getItem(LANGUAGE_SWITCH_NOTICE_KEY));
	} catch (e) {
		return null;
	}
}

export function clearLanguageSwitchNotice(): void {
	try {
		localStorage.removeItem(LANGUAGE_SWITCH_NOTICE_KEY);
	} catch (e) {
		// Nothing stored.
	}
}
