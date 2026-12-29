import {foldForSearch, searchOptionGroups} from '../search_options';
import {WCA_COUNTRIES} from '../../../../../shared/wca_geo';
import {countryName} from '../../../../util/country-name';
import {COUNTRY_SEARCH_WORDS} from '../../../community/my_schedule/competition-region';

const countries = (locale: string) => [
	{
		header: 'Countries',
		options: WCA_COUNTRIES.map((c) => ({
			value: c.iso2,
			label: countryName(c.iso2, locale),
			keywords: [countryName(c.iso2, locale), c.name, ...(COUNTRY_SEARCH_WORDS[c.iso2] ?? [])],
		})),
	},
];
const find = (locale: string, query: string) =>
	searchOptionGroups(countries(locale), query).flatMap((group) => group.options.map((o) => o.value));

describe('foldForSearch', () => {
	it('drops case and accents, Turkish I and İ included', () => {
		expect(foldForSearch('İSVİÇRE')).toBe('isvicre');
		expect(foldForSearch('ISPARTA')).toBe(foldForSearch('ısparta'));
		expect(foldForSearch('Włochy')).toBe('wlochy');
		expect(foldForSearch('Đan Mạch')).toBe('dan mach');
		expect(foldForSearch('Côte d’Ivoire')).toBe('cote divoire');
	});
});

describe('searchOptionGroups', () => {
	it.each([
		['tr', 'turk', 'TR'],
		['tr', 'İSVİÇRE', 'CH'],
		['tr', 'isvicre', 'CH'],
		['tr', 'ISVICRE', 'CH'],
		['tr', 'ırak', 'IQ'],
		['tr', 'Germany', 'DE'],
		['tr', 'cekya', 'CZ'],
		['pl', 'wlochy', 'IT'],
		['vi', 'dan mach', 'DK'],
		['ja', 'ドイツ', 'DE'],
		['ko', '독일', 'DE'],
		['ru', 'германия', 'DE'],
		['tr', 'İngiltere', 'GB'],
		['tr', 'ingil', 'GB'],
		['tr', 'England', 'GB'],
		['tr', 'UK', 'GB'],
		['en', 'uk', 'GB'],
		['en', 'ukr', 'UA'],
		['tr', 'ABD', 'US'],
		['tr', 'usa', 'US'],
		['en', 'America', 'US'],
		['en', 'uae', 'AE'],
		['en', 'holland', 'NL'],
	])('in %s, "%s" finds %s first', (locale, query, iso2) => {
		expect(find(locale, query)[0]).toBe(iso2);
	});

	it('puts names that start with the text before those that only hold it', () => {
		const found = find('en', 'in');
		expect(found.indexOf('IN')).toBeLessThan(found.indexOf('AR'));
	});

	it('keeps every row for an empty text and none for one nobody has', () => {
		expect(find('tr', '  ')).toHaveLength(WCA_COUNTRIES.length);
		expect(searchOptionGroups(countries('tr'), 'zzz')).toEqual([]);
	});

	it('drops a group without a match and searches a plain label', () => {
		const groups = [{options: [{value: '', label: 'Dünya'}]}, ...countries('tr')];
		expect(searchOptionGroups(groups, 'dunya')).toEqual([{options: [{value: '', label: 'Dünya'}]}]);
	});
});
