// One formatter per language, shared by every caller: building it per table row would
// repeat the same locale lookup fifty times a page.
const regionNamesByLocale = new Map<string, Intl.DisplayNames | null>();

/**
 * "TR" -> "Türkiye", "NL" -> "Hollanda", in the language the reader has the app in
 * (owner, 2026-12-09: a two-letter code had to be decoded in your head). Falls back to the
 * code itself for anything the runtime does not know, and to a dash for a value that is not
 * a country code at all (signups the geo lookup could not place are stored as "NONE").
 */
export function countryName(code: string, locale: string): string {
	if (!/^[A-Z]{2}$/.test(code)) return '-';
	if (!regionNamesByLocale.has(locale)) {
		try {
			regionNamesByLocale.set(locale, new Intl.DisplayNames([locale], {type: 'region'}));
		} catch {
			regionNamesByLocale.set(locale, null);
		}
	}
	try {
		return regionNamesByLocale.get(locale)?.of(code) || code;
	} catch {
		return code;
	}
}
