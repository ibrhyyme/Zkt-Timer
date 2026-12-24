jest.mock('../../../battle/useBattleLaunch', () => ({useBattleLaunch: () => null}));
// What the server seeded into the `ssr` slice; the real reader decides whether it fits the path.
let mockSeededCategory: unknown = null;
jest.mock('../../../../util/trainer/useTrainerCategorySeo', () => {
	const {readTrainerCategorySeo} = jest.requireActual('../../../../util/trainer/category_seo');
	return {useTrainerCategorySeo: (path: string) => readTrainerCategorySeo(mockSeededCategory, path)};
});

import React from 'react';
import ReactDOM from 'react-dom/server';
import Helmet from 'react-helmet';
import {I18nextProvider} from 'react-i18next';
import {createI18nInstance} from '../../../../../server/i18n_server';
import Header, {canonicalSpelling} from '../Header';

/** The <head> link tags react-helmet produces for `path` rendered in `lang`, as SSR sends them. */
function headLinks(path: string, lang: string): string {
	ReactDOM.renderToString(
		<I18nextProvider i18n={createI18nInstance(lang)}>
			<Header path={path} />
		</I18nextProvider>
	);
	return Helmet.renderStatic().link.toString();
}

describe('Header language URLs', () => {
	it('makes each translation its own canonical page', () => {
		expect(headLinks('/', 'en')).toContain('rel="canonical" href="https://zktimer.app/"');
		expect(headLinks('/', 'tr')).toContain('rel="canonical" href="https://zktimer.app/?lang=tr"');
	});

	it('links every translation with hreflang on an indexable page', () => {
		const links = headLinks('/trainer', 'tr');
		expect(links).toContain('hrefLang="tr" href="https://zktimer.app/trainer?lang=tr"');
		expect(links).toContain('hrefLang="en" href="https://zktimer.app/trainer"');
		expect(links).toContain('hrefLang="zh-Hans" href="https://zktimer.app/trainer?lang=zh"');
		expect(links).toContain('hrefLang="x-default" href="https://zktimer.app/trainer"');
	});

	it('gives the scramble page an address per language', () => {
		const links = headLinks('/scramble', 'tr');
		expect(links).toContain('rel="canonical" href="https://zktimer.app/scramble?lang=tr"');
		// 23 languages and x-default
		expect(links.match(/hrefLang=/g)).toHaveLength(24);
	});

	it('leaves hreflang off noindex pages', () => {
		expect(headLinks('/settings', 'tr')).not.toContain('hrefLang');
	});

	it('gives profiles and competitions one address in every language', () => {
		for (const path of ['/user/ibrhyyme', '/competitions/WC2025']) {
			const links = headLinks(path, 'tr');
			expect(links).toContain(`rel="canonical" href="https://zktimer.app${path}"`);
			expect(links).not.toContain('hrefLang');
		}
		expect(headLinks('/competitions/records', 'tr')).toContain('rel="canonical" href="https://zktimer.app/competitions/records?lang=tr"');
	});
});

describe('canonicalSpelling', () => {
	it('drops the trailing slash and the capitals of a fixed address', () => {
		expect(canonicalSpelling('/trainer/')).toBe('/trainer');
		expect(canonicalSpelling('/Competitions')).toBe('/competitions');
		expect(canonicalSpelling('/Trainer/Algorithms/OLL/')).toBe('/trainer/algorithms/oll');
		expect(headLinks('/trainer/', 'tr')).toContain('rel="canonical" href="https://zktimer.app/trainer?lang=tr"');
		expect(headLinks('/Trainer/Modes', 'en')).toContain('rel="canonical" href="https://zktimer.app/trainer"');
	});

	it('leaves the timer and an empty path as they were', () => {
		expect(canonicalSpelling('/')).toBe('/');
		expect(canonicalSpelling('')).toBe('');
	});

	it('keeps the letters of names and codes', () => {
		for (const path of ['/user/IbrHyyme', '/competitions/WC2025', '/trainer/sets/my-OLL-aB3x', '/solve/aZ09Q']) {
			expect(canonicalSpelling(path)).toBe(path);
			expect(canonicalSpelling(`${path}/`)).toBe(path);
		}
		expect(canonicalSpelling('/Competitions/WC2025')).toBe('/competitions/WC2025');
	});
});

/** The <title>, meta tags and link tags react-helmet produces for `path` in `lang`. */
function head(path: string, lang: string): {title: string; meta: string; links: string} {
	ReactDOM.renderToString(
		<I18nextProvider i18n={createI18nInstance(lang)}>
			<Header path={path} />
		</I18nextProvider>
	);
	const helmet = Helmet.renderStatic();
	return {title: helmet.title.toString(), meta: helmet.meta.toString(), links: helmet.link.toString()};
}

describe('Header trainer category pages', () => {
	afterEach(() => {
		mockSeededCategory = null;
	});

	it('gives each category page its own title, description and self canonical', () => {
		mockSeededCategory = {slug: 'oll', category: 'OLL', caseCount: 57};
		const oll = head('/trainer/algorithms/oll', 'tr');
		expect(oll.title).toContain('OLL Trainer: 57 algoritma | ZKT Timer');
		expect(oll.meta).toContain('name="description" content="Son Katmanı Yönlendirme (OLL).');
		expect(oll.links).toContain('rel="canonical" href="https://zktimer.app/trainer/algorithms/oll?lang=tr"');
		expect(oll.links).toContain('hrefLang="x-default" href="https://zktimer.app/trainer/algorithms/oll"');
		expect(oll.meta).not.toContain('noindex');

		mockSeededCategory = {slug: 'pll', category: 'PLL', caseCount: 21};
		const pll = head('/trainer/algorithms/pll', 'en');
		expect(pll.title).toContain('PLL Trainer: 21 algorithms | ZKT Timer');
		expect(pll.links).toContain('rel="canonical" href="https://zktimer.app/trainer/algorithms/pll"');
	});

	it('keeps the catalog copy when the seeded category is not this page', () => {
		mockSeededCategory = {slug: 'oll', category: 'OLL', caseCount: 57};
		const i18n = createI18nInstance('en');
		expect(head('/trainer/algorithms/pll', 'en').title).toContain(i18n.t('seo.trainer_algorithms_title'));
	});

	it('marks the study screen, the judge tool, the native data bridge and the solve history noindex', () => {
		expect(head('/trainer/algorithms/train', 'en').meta).toContain('content="noindex, nofollow"');
		expect(head('/judge/approve', 'en').meta).toContain('content="noindex, nofollow"');
		expect(head('/native-migrate', 'en').meta).toContain('content="noindex, nofollow"');
		expect(head('/solves', 'en').meta).toContain('content="noindex, nofollow"');
	});
});
