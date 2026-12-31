jest.mock('../../../battle/useBattleLaunch', () => ({useBattleLaunch: () => null}));
let mockSeededCategory: unknown = null;
let mockSeededCatalog: unknown = null;
jest.mock('../../../../util/trainer/useTrainerCategorySeo', () => {
	const {readTrainerCatalog, readTrainerCategorySeo} = jest.requireActual('../../../../util/trainer/category_seo');
	return {
		useTrainerCategorySeo: (path: string) => readTrainerCategorySeo(mockSeededCategory, path),
		useTrainerCatalog: (path: string) => readTrainerCatalog(mockSeededCatalog, path),
	};
});
let mockMe: unknown = null;
jest.mock('../../../../util/hooks/useMe', () => ({useMe: () => mockMe}));

import React from 'react';
import ReactDOM from 'react-dom/server';
import {I18nextProvider} from 'react-i18next';
import {StaticRouter} from 'react-router-dom';
import {SUPPORTED_LANGUAGES} from '../../../../../shared/i18n_language';
import {createI18nInstance} from '../../../../../server/i18n_server';
import PageSummary from '../PageSummary';

/** The markup a crawler gets for `path` in `lang` while the App shell is still booting. */
function render(path: string, lang: string): string {
	return ReactDOM.renderToStaticMarkup(
		<I18nextProvider i18n={createI18nInstance(lang)}>
			<StaticRouter location={lang === 'en' ? path : `${path}?lang=${lang}`}>
				<PageSummary path={path} />
			</StaticRouter>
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

	it('links every category from the catalog, in the page language, and from no other page', () => {
		mockSeededCatalog = ['OLL', '2x2 EG1'];
		const german = render('/trainer/algorithms', 'de');
		const english = render('/trainer/algorithms', 'en');
		const hub = render('/trainer', 'de');
		mockSeededCatalog = null;
		expect(german).toContain('<li><a href="/trainer/algorithms/oll?lang=de">OLL</a></li>');
		expect(german).toContain('<li><a href="/trainer/algorithms/2x2-eg1?lang=de">2x2 EG1</a></li>');
		expect(english).toContain('<li><a href="/trainer/algorithms/oll">OLL</a></li>');
		expect(hub).not.toContain('/trainer/algorithms/oll');
		// Without a seed (library unreadable) the page keeps its heading and the menu links.
		const bare = render('/trainer/algorithms', 'de');
		expect(bare).toContain('<h1');
		expect(bare).toContain('href="/help?lang=de"');
		expect(bare.match(/<ul/g)).toHaveLength(1);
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

	describe('on the timer', () => {
		const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;');

		afterEach(() => {
			mockMe = null;
		});

		it('prints the heading of the page and the text a visitor finds under the timer', () => {
			const html = render('/', 'tr');
			const t = createI18nInstance('tr').t;
			expect(html.match(/<h1/g)).toHaveLength(1);
			expect(html).toContain(`>${esc(t('seo.timer_title'))}</h1>`);
			expect(html.match(/<h2/g)).toHaveLength(1);
			expect(html).toContain(`>${esc(t('home_info.heading'))}</h2>`);
			for (const paragraph of t('home_info.intro', {returnObjects: true}) as any[]) {
				expect(html).toContain(esc(paragraph));
			}
			for (const section of t('home_info.sections', {returnObjects: true}) as any[]) {
				expect(html).toContain(`>${esc(section.title)}</h3>`);
			}
			expect(html).toContain('href="/scramble?lang=tr"');
			expect(html).toContain('href="/help?lang=tr#smart-cube"');
		});

		it.each([...SUPPORTED_LANGUAGES])('fills every line of the text in %s', (lang) => {
			const text = render('/', lang).replace(/<[^>]+>/g, '\n');
			expect(text).not.toMatch(/\{\{|\b(home_info|welcome_\w+|seo|scramble_page|help)\.[a-z_]/);
		});

		it('leaves the text out for a signed-in visitor, whose timer has none', () => {
			mockMe = {id: 'u1'};
			const html = render('/', 'en');
			expect(html.match(/<h1/g)).toHaveLength(1);
			expect(html).not.toContain(esc(createI18nInstance('en').t('home_info.heading')));
		});

		it('keeps the page title as the heading and has no text in Vietnamese', () => {
			const html = render('/', 'vi');
			const t = createI18nInstance('vi').t;
			expect(html).toContain(`>${esc(t('seo.home_title'))}</h1>`);
			expect(html).not.toContain('zt-home-info');
			expect(html).not.toContain('<h2');
			expect(html).not.toContain('/scramble');

			const english = render('/', 'en');
			const en = createI18nInstance('en').t;
			expect(english).toContain(`>${esc(en('seo.timer_title'))}</h1>`);
			expect(english).toContain(`>${esc(en('home_info.heading'))}</h2>`);
		});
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
