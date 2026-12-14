import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { Capacitor } from '@capacitor/core';

import enTranslation from './locales/en/translation.json';
import {
	FALLBACK_LANGUAGE,
	SUPPORTED_LANGUAGES,
	localeFileUrl,
	matchSupportedLanguage,
} from '../../shared/i18n_language';
import { LANGUAGE_QUERY_PARAM, languageFromQuery } from '../../shared/seo_language';
import { settleLanguageSwitch } from './language_switch';

// Only the fallback language is in the bundle. The others (23 languages, about 450 KB of
// JSON each) are copied to dist/locales/ by esbuild.js and fetched when picked, so a visitor
// downloads one language instead of all of them. The SSR page preloads the one it rendered
// (server/html_template.ts), and the client waits for it before hydrating (App.tsx).
const resources = {
	en: { translation: enTranslation },
};

const localeBackend = {
	type: 'backend' as const,
	init() {},
	read(language: string, _namespace: string, callback: (err: unknown, data: unknown) => void) {
		if (typeof window === 'undefined' || typeof fetch === 'undefined') {
			callback(null, {});
			return;
		}
		const version = String((window as any).__ASSET_VERSION__ || '');
		fetch(localeFileUrl(language, version))
			.then((res) => {
				if (!res.ok) throw new Error(`locale ${language}: HTTP ${res.status}`);
				return res.json();
			})
			// A failed load leaves the language on the English fallback; the next launch retries.
			.then((data) => callback(null, data), (err) => callback(err, null));
	},
};

const LANGUAGE_KEY = 'zkt_language';

function readQueryLanguage(): string | null {
	try {
		return languageFromQuery(new URLSearchParams(window.location.search).get(LANGUAGE_QUERY_PARAM));
	} catch (e) {
		// No URLSearchParams.
		return null;
	}
}

/**
 * A language this browser already settled on: one the user picked, one a previous launch
 * detected, or (web) the cookie the SSR router set from Accept-Language. When it exists it
 * always wins; device detection below only fills the gap on a first native launch.
 */
function readSavedLanguage(): string | null {
	if (typeof window === 'undefined') return null;
	// ?lang= (a translation's own address, see shared/seo_language.ts): the SSR router
	// rendered the page in it, so it wins over everything saved before.
	const fromQuery = readQueryLanguage();
	if (fromQuery) return fromQuery;
	try {
		const stored = window.localStorage.getItem(LANGUAGE_KEY);
		if (matchSupportedLanguage(stored)) return stored;
	} catch (e) {
		// Storage blocked: fall through to the cookie.
	}
	try {
		const match = document.cookie.match(/(?:^|;\s*)zkt_language=([^;]+)/);
		if (match && matchSupportedLanguage(decodeURIComponent(match[1]))) return match[1];
	} catch (e) {
		// No cookie access.
	}
	return null;
}

// Web: the one-time move off English (shared/language_switch.ts) settles before the saved
// language is read, following what the SSR router decided for this page. The native app has
// no server and asks the device after boot (settleNativeLanguageSwitch).
if (typeof window !== 'undefined' && !Capacitor.isNativePlatform()) {
	settleLanguageSwitch(readQueryLanguage(), navigator.languages || [navigator.language]);
}

const savedLanguageAtBoot = readSavedLanguage();

const initDone = i18n
	.use(localeBackend)
	.use(LanguageDetector)
	.use(initReactI18next)
	.init({
		resources,
		partialBundledLanguages: true,
		fallbackLng: FALLBACK_LANGUAGE,
		supportedLngs: [...SUPPORTED_LANGUAGES],
		returnObjects: true,
		interpolation: {
			escapeValue: false,
		},
		detection: {
			// navigator is the last resort: the web always has the SSR cookie, so it only
			// matters in the native app, whose local bundle has no server to set one.
			// querystring first: a ?lang= page was rendered in that language on the server.
			order: ['querystring', 'localStorage', 'cookie', 'navigator'],
			lookupQuerystring: LANGUAGE_QUERY_PARAM,
			lookupLocalStorage: LANGUAGE_KEY,
			lookupCookie: LANGUAGE_KEY,
			caches: ['localStorage'],
		},
		react: {
			useSuspense: false,
		},
	});

/** Resolves once the starting language is loaded (or failed to load). Render after it. */
export const i18nReady: Promise<void> = initDone.then(
	() => undefined,
	() => undefined
);

// Client-side: update HTML lang attribute and set cookie for SSR
function resolveLang(lng: string): string {
	return matchSupportedLanguage(lng) || FALLBACK_LANGUAGE;
}

/**
 * First native launch with nothing saved: follow the phone's language. The WebView's
 * navigator.language is not enough on iOS, where WKWebView reports the app's own
 * localization (English) instead of the system language, so ask the Device plugin.
 * The plugin is probed at runtime because an older native shell may not ship it
 * (OTA bundles reach builds made before it was added); without it navigator stays.
 */
async function adoptDeviceLanguage(): Promise<void> {
	if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Device')) return;
	const languageAtStart = i18n.language;
	try {
		const { Device } = await import('@capacitor/device');
		const { value } = await Device.getLanguageCode();
		const deviceLanguage = matchSupportedLanguage(value) || FALLBACK_LANGUAGE;
		// The user may have opened the language picker while the plugin answered.
		if (i18n.language !== languageAtStart) return;
		if (resolveLang(i18n.language) !== deviceLanguage) {
			await i18n.changeLanguage(deviceLanguage);
		}
	} catch (e) {
		// Keep the navigator-based guess.
	}
}

/**
 * Native half of the one-time move off English (shared/language_switch.ts). iOS reports the
 * app's own localization in navigator, so the phone's language comes from the Device plugin
 * when the shell has it; the timer's card then tells the user (LanguageSwitchCard).
 */
async function settleNativeLanguageSwitch(): Promise<void> {
	if (!Capacitor.isNativePlatform()) return;
	const tags: string[] = [...(navigator.languages || [navigator.language])];
	if (Capacitor.isPluginAvailable('Device')) {
		try {
			const { Device } = await import('@capacitor/device');
			const { value } = await Device.getLanguageCode();
			tags.unshift(value);
		} catch (e) {
			// navigator alone.
		}
	}
	const switchTo = settleLanguageSwitch(null, tags);
	if (switchTo && resolveLang(i18n.language) === 'en') {
		await i18n.changeLanguage(switchTo);
	}
}

if (typeof document !== 'undefined') {
	const lng = resolveLang(i18n.language);
	document.documentElement.lang = lng;
	document.cookie = `zkt_language=${lng};path=/;max-age=31536000`;

	i18n.on('languageChanged', (newLng: string) => {
		const resolved = resolveLang(newLng);
		document.documentElement.lang = resolved;
		document.cookie = `zkt_language=${resolved};path=/;max-age=31536000`;
	});

	if (!savedLanguageAtBoot) {
		adoptDeviceLanguage();
	} else {
		settleNativeLanguageSwitch();
	}
}

export default i18n;
