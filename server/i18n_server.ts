import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { FALLBACK_LANGUAGE, SUPPORTED_LANGUAGES } from '../shared/i18n_language';

import trTranslation from '../client/i18n/locales/tr/translation.json';
import enTranslation from '../client/i18n/locales/en/translation.json';
import esTranslation from '../client/i18n/locales/es/translation.json';
import ruTranslation from '../client/i18n/locales/ru/translation.json';
import zhTranslation from '../client/i18n/locales/zh/translation.json';
import deTranslation from '../client/i18n/locales/de/translation.json';
import frTranslation from '../client/i18n/locales/fr/translation.json';
import itTranslation from '../client/i18n/locales/it/translation.json';
import ptTranslation from '../client/i18n/locales/pt/translation.json';
import plTranslation from '../client/i18n/locales/pl/translation.json';
import nlTranslation from '../client/i18n/locales/nl/translation.json';
import ukTranslation from '../client/i18n/locales/uk/translation.json';
import viTranslation from '../client/i18n/locales/vi/translation.json';
import idTranslation from '../client/i18n/locales/id/translation.json';
import msTranslation from '../client/i18n/locales/ms/translation.json';
import thTranslation from '../client/i18n/locales/th/translation.json';
import jaTranslation from '../client/i18n/locales/ja/translation.json';
import koTranslation from '../client/i18n/locales/ko/translation.json';
import hiTranslation from '../client/i18n/locales/hi/translation.json';
import filTranslation from '../client/i18n/locales/fil/translation.json';
import csTranslation from '../client/i18n/locales/cs/translation.json';
import roTranslation from '../client/i18n/locales/ro/translation.json';
import huTranslation from '../client/i18n/locales/hu/translation.json';

// Every language, so SSR and server notifications render in any of them. The client
// bundle carries English only and fetches the rest (client/i18n/i18n.ts).
const resources = {
	tr: { translation: trTranslation },
	en: { translation: enTranslation },
	es: { translation: esTranslation },
	ru: { translation: ruTranslation },
	zh: { translation: zhTranslation },
	de: { translation: deTranslation },
	fr: { translation: frTranslation },
	it: { translation: itTranslation },
	pt: { translation: ptTranslation },
	pl: { translation: plTranslation },
	nl: { translation: nlTranslation },
	uk: { translation: ukTranslation },
	vi: { translation: viTranslation },
	id: { translation: idTranslation },
	ms: { translation: msTranslation },
	th: { translation: thTranslation },
	ja: { translation: jaTranslation },
	ko: { translation: koTranslation },
	hi: { translation: hiTranslation },
	fil: { translation: filTranslation },
	cs: { translation: csTranslation },
	ro: { translation: roTranslation },
	hu: { translation: huTranslation },
};

export function createI18nInstance(lng: string = 'en') {
	const instance = i18n.createInstance();
	instance.use(initReactI18next).init({
		resources,
		lng,
		fallbackLng: FALLBACK_LANGUAGE,
		supportedLngs: [...SUPPORTED_LANGUAGES],
		returnObjects: true,
		interpolation: {
			escapeValue: false,
		},
		react: {
			useSuspense: false,
		},
	});
	return instance;
}
