import {COUNTRY_TO_CONTINENT} from '../../../../shared/wca_geo';

// Where the competition list looks. A region is '' (the whole world), a WCA
// continent id ('_Europe') or a country code ('DE'). The home country is the one
// whose competitions lead the list: Cloudflare's guess from the address, unless
// the viewer picked another. Both stay on the device: a preference for this list,
// not account data.

const REGION_KEY = 'wca_comp_region_filter';
const HOME_KEY = 'wca_comp_home_country';

// WCA's multi-location competitions (FMC held in several cities at once) carry a
// made-up country per continent. XM (Americas) and XW (world) span continents
// and only appear when the whole world is shown.
const MULTI_COUNTRY_CONTINENT: Record<string, string> = {
	XA: '_Asia',
	XE: '_Europe',
	XF: '_Africa',
	XN: '_North America',
	XO: '_Oceania',
	XS: '_South America',
};

// What people type for a country whose official name they do not use. For the search only,
// never shown, so these are not translated.
export const COUNTRY_SEARCH_WORDS: Record<string, string[]> = {
	AE: ['UAE', 'BAE', 'Dubai'],
	GB: ['UK', 'England', 'Great Britain', 'İngiltere'],
	NL: ['Holland'],
	US: ['USA', 'America', 'ABD'],
};

export function isCountry(code: string): boolean {
	return !!COUNTRY_TO_CONTINENT[code];
}

function isRegion(value: string): boolean {
	return value === '' || isCountry(value) || Object.values(COUNTRY_TO_CONTINENT).includes(value);
}

/** Translation key of a WCA continent id ('_North America'). */
export function continentKey(id: string): string {
	return `my_schedule.continent_${id.slice(1).toLowerCase().replace(' ', '_')}`;
}

export function matchesRegion(countryIso2: string | null | undefined, region: string): boolean {
	if (!region) return true;
	const code = (countryIso2 || '').toUpperCase();
	if (region.startsWith('_')) {
		return (COUNTRY_TO_CONTINENT[code] || MULTI_COUNTRY_CONTINENT[code]) === region;
	}
	return code === region;
}

function read(key: string, valid: (value: string) => boolean): string {
	if (typeof window === 'undefined') return '';
	try {
		const value = localStorage.getItem(key) || '';
		return valid(value) ? value : '';
	} catch {
		return '';
	}
}

function write(key: string, value: string): void {
	if (typeof window === 'undefined') return;
	try {
		if (value) localStorage.setItem(key, value);
		else localStorage.removeItem(key);
	} catch {
		// Storage full or disabled: the choice lasts for this visit only.
	}
}

export const getRegionFilter = () => read(REGION_KEY, isRegion);
export const setRegionFilter = (region: string) => write(REGION_KEY, region);
export const getHomeCountry = () => read(HOME_KEY, isCountry);
export const setHomeCountry = (country: string) => write(HOME_KEY, country);
