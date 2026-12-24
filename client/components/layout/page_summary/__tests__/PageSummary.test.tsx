jest.mock('../../../battle/useBattleLaunch', () => ({useBattleLaunch: () => null}));
let mockSeededCategory: unknown = null;
jest.mock('../../../../util/trainer/useTrainerCategorySeo', () => {
	const {readTrainerCategorySeo} = jest.requireActual('../../../../util/trainer/category_seo');
	return {useTrainerCategorySeo: (path: string) => readTrainerCategorySeo(mockSeededCategory, path)};
});

import React from 'react';
import ReactDOM from 'react-dom/server';
import {I18nextProvider} from 'react-i18next';
import {createI18nInstance} from '../../../../../server/i18n_server';
import PageSummary from '../PageSummary';

/** The markup a crawler gets for `path` in `lang` while the App shell is still booting. */
function render(path: string, lang: string): string {
	return ReactDOM.renderToStaticMarkup(
		<I18nextProvider i18n={createI18nInstance(lang)}>
			<PageSummary path={path} />
		</I18nextProvider>
	);
}

describe('PageSummary', () => {
	it('prints the page title and description that its <head> carries', () => {
		const i18n = createI18nInstance('en');
		const html = render('/trainer', 'en');
		expect(html).toContain(`<h1 class="zt-page-summary__title">`);
		expect(html).toContain(i18n.t('seo.trainer_description').replace(/'/g, '&#x27;'));
		expect(html).not.toBe('');
	});

	it('links the main sections with real hrefs in the page language', () => {
		const html = render('/competitions', 'tr');
		expect(html).toContain('href="/?lang=tr"');
		expect(html).toContain('href="/trainer?lang=tr"');
		expect(html).toContain('href="/help?lang=tr"');
		expect(render('/competitions', 'en')).toContain('href="/"');
	});

	it("prints a category page's own heading", () => {
		mockSeededCategory = {slug: 'zbls', category: 'ZBLS', caseCount: 42};
		const html = render('/trainer/algorithms/zbls', 'en');
		mockSeededCategory = null;
		expect(html).toContain('<h1 class="zt-page-summary__title">ZBLS algorithms: all 42 cases</h1>');
		expect(html).toContain('Zborowski-Bruchem Last Slot (ZBLS).');
	});

	it('writes out the cases, the text and the related categories of a category with a text', () => {
		mockSeededCategory = {
			slug: 'pll',
			category: 'PLL',
			caseCount: 2,
			page: {
				groups: [
					{subset: 'Adj corners', cases: [{name: 'T', algorithm: "R U R' U'"}]},
					{subset: 'Edge perm', cases: [{name: 'H', algorithm: 'M2 U M2'}]},
				],
				related: ['2-Look PLL', 'OLL'],
			},
		};
		const html = render('/trainer/algorithms/pll', 'tr');
		mockSeededCategory = null;
		const t = createI18nInstance('tr').t;
		expect(html.match(/<h1/g)).toHaveLength(1);
		expect(html).toContain('<li>T: R U R&#x27; U&#x27;</li>');
		expect(html).toContain('<li>H: M2 U M2</li>');
		expect(html).toContain(`<h2>${t('trainer.subset_names.adj_corners')}</h2>`);
		expect(html).toContain(t('trainer.cat_page.how_to').replace(/'/g, '&#x27;'));
		expect(html).toContain((t('trainer.cat_page.text.pll.sections', {returnObjects: true}) as any)[0].title);
		expect(html).toContain('href="/trainer/algorithms/2-look-pll?lang=tr"');
	});

	it('prints the scramble page heading, introduction and sections', () => {
		const html = render('/scramble', 'tr');
		const t = createI18nInstance('tr').t;
		const esc = (text: string) => text.replace(/'/g, '&#x27;');
		expect(html.match(/<h1/g)).toHaveLength(1);
		expect(html).toContain(`>${esc(t('scramble_page.heading'))}</h1>`);
		expect(html).toContain(esc(t('scramble_page.intro')));
		for (const section of t('scramble_page.sections', {returnObjects: true}) as any[]) {
			expect(html).toContain(esc(section.title));
		}
	});

	it('prints the rooms introduction on the list only', () => {
		const title = (createI18nInstance('en').t('rooms.intro_sections', {returnObjects: true}) as any)[0].title;
		expect(render('/rooms', 'en')).toContain(title);
		expect(render('/rooms/abc', 'en')).not.toContain(title);
	});

	it('renders nothing on noindex pages', () => {
		expect(render('/settings', 'en')).toBe('');
		expect(render('/competitions/zkt-some-open', 'en')).toBe('');
		expect(render('/battle/online', 'en')).toBe('');
	});

	it('renders nothing on a path with no copy of its own', () => {
		expect(render('/solve/abc123', 'en')).toBe('');
	});
});
