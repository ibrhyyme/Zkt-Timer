import React, { ReactNode } from 'react';
import { randomBytes } from 'crypto';
import { thunk } from 'redux-thunk';
import ReactDOM from 'react-dom/server';
import promise from 'redux-promise-middleware';
import { applyMiddleware, createStore, Store } from 'redux';
import type { Request } from 'express';
import { Provider } from 'react-redux';
import { StaticRouter, Switch } from 'react-router-dom';
import { minifyPage } from './util/minify_page';
import { PageContext, routes, SsrMeta } from '../client/components/layout/Routes';
import htmlTemplate, { HtmlPagePayload } from './html_template';
import reducers from '../client/reducers/reducers';
import { initUserAccount } from './models/store';

import { Helmet } from 'react-helmet';
import { mapSingleRoute } from '../client/components/map_route';
import { ApolloClient, ApolloProvider, InMemoryCache, ApolloLink } from '@apollo/client';
import { I18nextProvider } from 'react-i18next';
import { createI18nInstance } from './i18n_server';
import { FALLBACK_LANGUAGE, matchSupportedLanguage, parseAcceptLanguage, pickSupportedLanguage } from '../shared/i18n_language';
import { loadErrorMessages, loadDevMessages } from "@apollo/client/dev";
import { logger } from './services/logger';
import { ErrorCode } from './constants/errors';
import { fillRedirectParams, mergeRedirectQuery } from '../shared/redirect_query';
import { LANGUAGE_QUERY_PARAM, languageFromQuery } from '../shared/seo_language';
import { LANGUAGE_SWITCH_KEY, NO_LANGUAGE_SWITCH, pickLanguageSwitch } from '../shared/language_switch';
import { seedBattleLaunch } from './services/battle_launch_ssr';
import { seedSiteConfig } from './services/site_config_ssr';
import { guestAdsAllowed } from './services/guest_ads';
import { setAdPageHeaders } from './util/security_headers';
import { seedTrainerCategory } from './services/trainer_category_ssr';
import { TRAINER_CATEGORY_ROUTE } from '../client/util/trainer/category_seo';

if (process.env.NODE_ENV !== "production") {
	loadDevMessages();
	loadErrorMessages();
}

const mappedRoutes: ReactNode[] = [];

function safeStringify(object) {
	return JSON.stringify(object)
		.replace(/<\/(script)/gi, '<\\/$1')
		.replace(/<!--/g, '<\\!--')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');
}

function renderFullPage(html, helmet, preloadedState, path: string, lang: string = 'en', hasLoadingCover: boolean, nonce?: string) {
	let cleanState = JSON.stringify(preloadedState).replace(/</g, '\\u003c');
	cleanState = safeStringify(cleanState);

	const deploymentId = process.env.DEPLOYMENT_ID || 'app';

	const payload: HtmlPagePayload = {
		html,
		helmet,
		cleanState,
		distBase: process.env.DIST_BASE_URI || '/dist',
		resourceBase: process.env.RESOURCES_BASE_URI || '/public',
		jsFileName: `${deploymentId}.min.js`,
		cssFileName: `${deploymentId}.min.css`,
		lang,
		path,
		hasLoadingCover,
		nonce,
	};

	return htmlTemplate(payload);
}

const SITE_URL = 'https://zktimer.app';

/**
 * Emits a route's own <head> tags during SSR.
 *
 * Rendered AFTER the router so react-helmet's last-one-wins resolution lets it
 * override the site-wide defaults that App's own <Header> produces. Needed because
 * App hides its route children behind `appLoaded`, which never becomes true on the
 * server, so the page component's Helmet never runs. Crawlers don't execute JS, so
 * this is the only copy of these tags they will ever see.
 */
function SsrMetaTags({meta, path}: {meta: SsrMeta; path: string}) {
	const url = `${SITE_URL}${path}`;
	const image = meta.image
		? (meta.image.startsWith('http') ? meta.image : `${SITE_URL}${meta.image}`)
		: null;

	return (
		<Helmet>
			{meta.title ? <title>{meta.title}</title> : null}
			{meta.title ? <meta property="og:title" content={meta.title} /> : null}
			{meta.title ? <meta name="twitter:title" content={meta.title} /> : null}
			{meta.description ? <meta name="description" content={meta.description} /> : null}
			{meta.description ? <meta property="og:description" content={meta.description} /> : null}
			{meta.description ? <meta name="twitter:description" content={meta.description} /> : null}
			{image ? <meta property="og:image" content={image} /> : null}
			{image ? <meta property="og:image:secure_url" content={image} /> : null}
			{image ? <meta name="twitter:image" content={image} /> : null}
			<meta property="og:url" content={url} />
		</Helmet>
	);
}

function createComponents(req, store, route?: PageContext, nonce?: string) {
	// Detect language from cookie for SSR
	const lng = matchSupportedLanguage(req.cookies?.zkt_language) || FALLBACK_LANGUAGE;
	const i18nInstance = createI18nInstance(lng);

	const client = new ApolloClient({
		ssrMode: true,
		cache: new InMemoryCache(),
		link: ApolloLink.empty(),
	});

	const staticRouter = (
		<StaticRouter location={req.url} context={{}}>
			<I18nextProvider i18n={i18nInstance}>
				<ApolloProvider client={client}>
					<Provider store={store}>
						<Switch>
							{routes.map((route: { [key: string]: any }) => {
								route.exact = true;
								return mapSingleRoute(route);
							})}
						</Switch>
					</Provider>
				</ApolloProvider>
			</I18nextProvider>
		</StaticRouter>
	);

	let ssrMeta: SsrMeta | null = null;
	if (route?.ssrMeta) {
		try {
			ssrMeta = route.ssrMeta(store, req, i18nInstance.t.bind(i18nInstance));
		} catch (e) {
			// A broken meta builder must never take the page down with it.
			logger.warn('SSR meta builder failed', {path: route.path, error: e?.message || e});
		}
	}

	const tree = ssrMeta ? (
		<>
			{staticRouter}
			<SsrMetaTags meta={ssrMeta} path={ssrMeta.path || req.url.split('?')[0]} />
		</>
	) : (
		staticRouter
	);

	const markup = ReactDOM.renderToString(tree);
	const helmet = Helmet.renderStatic();
	const preloaded = store.getState();

	// The page shell is minified, React's markup goes in untouched (see minify_page.ts).
	const hasLoadingCover = markup.includes('zt-boot-cube');
	return minifyPage(
		(appMarkup) => renderFullPage(appMarkup, helmet, preloaded, req.url.split('?')[0], lng, hasLoadingCover, nonce),
		markup
	);
}

/**
 * Pages whose headers let the ad in. The policy comes with the first page and stays while the
 * visitor moves around the app, so it covers the whole app shell, ad or not. The pages outside it
 * (sign-in, sign-in returns, legal texts) keep the usual policy; /help is outside and has an ad.
 */
function pageMayShowAd(route: PageContext): boolean {
	return !route.standalone || route.path === '/help';
}

function appUseRouteForPage(routePath, route: PageContext) {
	global.app.all(routePath, async (req, res) => {
		// ?lang=tr is the crawlable address of a translation (hreflang, sitemap; see
		// shared/seo_language.ts). It wins over the cookie and becomes the visitor's
		// language, as picking it in settings would; the client reads the same param.
		const queryLanguage = languageFromQuery(req.query?.[LANGUAGE_QUERY_PARAM]);
		// Once per browser (shared/language_switch.ts): a visitor saved as 'en' before their
		// language shipped moves to it. Only an existing cookie with no ?lang= can qualify; every
		// other path settles the language here, so the rule is recorded as done for them too.
		if (!req.cookies?.[LANGUAGE_SWITCH_KEY]) {
			const switchTo =
				!queryLanguage && req.cookies?.zkt_language
					? pickLanguageSwitch(req.cookies.zkt_language, parseAcceptLanguage(req.headers['accept-language']))
					: null;
			res.cookie(LANGUAGE_SWITCH_KEY, switchTo || NO_LANGUAGE_SWITCH, { maxAge: 365 * 24 * 60 * 60 * 1000, path: '/' });
			if (switchTo) {
				res.cookie('zkt_language', switchTo, { maxAge: 365 * 24 * 60 * 60 * 1000, path: '/' });
				req.cookies.zkt_language = switchTo;
			}
		}
		if (queryLanguage) {
			res.cookie('zkt_language', queryLanguage, { maxAge: 365 * 24 * 60 * 60 * 1000, path: '/' });
			if (req.cookies) req.cookies.zkt_language = queryLanguage;
		} else if (!req.cookies?.zkt_language) {
			// If no language cookie on first visit, detect from Accept-Language
			// Ranked by q value: a substring check used to find "en" inside
			// "tr-TR,tr;q=0.9,en;q=0.8" and served English to Turkish browsers.
			const preferred =
				pickSupportedLanguage(parseAcceptLanguage(req.headers['accept-language'])) || FALLBACK_LANGUAGE;
			res.cookie('zkt_language', preferred, { maxAge: 365 * 24 * 60 * 60 * 1000, path: '/' });
			// Render this first page in the same language the client will read back from
			// the cookie, otherwise hydration swaps every string on the first visit.
			if (req.cookies) req.cookies.zkt_language = preferred;
		}

		const store = createStore(reducers, {}, applyMiddleware(promise(), thunk));
		const promises: ((store: Store<any>, req: Request) => Promise<any>)[] = route.prefetchData || [];
		const me = await initUserAccount(store, req);

		// The root IS the timer on the web (Routes.ts, client/util/timer_path.ts): a visitor from
		// a "cube timer" search lands on it with a 200, no redirect. Until 2026-12-14 "/" 302'd to
		// the landing; then it 302'd to /timer, Google moved its rankings from "/" to /timer on
		// 12-18 and the new address ranked ~3 places lower. /timer is a routeRedirect (301) to "/".
		//
		// The landing is gone from the web (2026-12-14): Google kept /welcome?lang=tr as the
		// brand result. 301 so search engines move it to the timer. Only the native app, which
		// renders without this server, still shows the landing. The query travels along, so
		// /welcome?lang=tr opens the Turkish timer.
		if (routePath === '/welcome') {
			const search = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
			// res.redirect(url) alone resets the status to 302: pass it as the first argument.
			res.redirect(301, mergeRedirectQuery('/', search));
			return;
		}

		// Redirect to /login if page is restricted and user is not logged in
		if (route.restricted && !me) {
			res.status(401).redirect('/login?redirect=' + encodeURIComponent(req.url));
			return;
		}

		// Admin-only pages; everyone else sees 404. The mod role used to reach the
		// competition console here, but that console is gone, so mod grants nothing.
		if (route.admin) {
			if (!me || !me.admin) {
				res.status(404).sendFile(`${__dirname}/resources/not_found.html`);
				return;
			}
		}

		// Redirect to home page if user is logged in and on login page
		if (me && (routePath === '/login' || routePath === '/signup' || routePath === '/wca-signup' || routePath === '/social-signup')) {
			res.status(302).redirect('/');
			return;
		}

		// Online Battle launch flags for the menu, /ranks noindex and /battle (every page has the menu),
		// and the site config itself so feature-guarded pages know their flags on the first frame.
		await Promise.all([seedBattleLaunch(store, me), seedSiteConfig(store, me)]);
		// A trainer category page names its category in the title, description and h1. An address
		// with no such category used to answer 200 with the catalog's copy (Soft 404).
		const knownCategory = seedTrainerCategory(store, req.path);
		if (routePath === TRAINER_CATEGORY_ROUTE && !knownCategory) {
			res.status(404).sendFile(`${__dirname}/resources/not_found.html`);
			return;
		}

		let code = 200;
		try {
			await Promise.all(promises.map((f) => f(store, req)));
		} catch (e) {
			const errors = e?.graphQLErrors || [];
			let isNotFound = false;

			for (const graphErr of errors) {
				const errCode = graphErr?.extensions?.code;
				if (errCode === ErrorCode.NOT_FOUND) {
					isNotFound = true;
					break;
				}
			}

			if (isNotFound) {
				res.status(404).sendFile(`${__dirname}/resources/not_found.html`);
				return;
			}

			// For non-GraphQL errors, log and render page without prefetched data
			logger.warn('SSR prefetch failed, rendering without prefetched data', {
				path: routePath,
				error: e?.message || e,
			});
		}

		// Initiates the whole store
		const nonce = pageMayShowAd(route) && (await guestAdsAllowed(req)) ? randomBytes(16).toString('base64') : undefined;
		const html = createComponents(req, store, route, nonce);

		if (!code) {
			code = 500;
			logger.warn('Invalid status code when trying to generate page', {
				path: routePath,
			});
		}

		if (!res.headersSent) {
			const isAuthenticated = !!req.cookies?.session;
			res.setHeader(
				'Cache-Control',
				isAuthenticated
					? 'private, no-store'
					: 'public, s-maxage=300, max-age=60, stale-while-revalidate=30'
			);
			if (nonce) setAdPageHeaders(res, nonce);
			res.status(code).send(html);
		}
	});
}

export function mapPathToPage() {
	for (const route of routes) {
		mappedRoutes.push(mapSingleRoute(route));

		const routePath = route.path.replace(/\s/g, '');
		if ('redirect' in route && route.redirect) {
			redirectPage(routePath, route);
			continue;
		}

		appUseRouteForPage(routePath, route as PageContext);
	}
}

function redirectPage(routePath, route) {
	global.app.get(routePath, (req, res) => {
		const target = fillRedirectParams(route.redirect, req.params);
		// Keep the incoming query (`/trainer/standard?cat=pll` keeps `cat`); the target's own
		// query wins on a shared key. Same helper as the in-app redirect in map_route.tsx.
		const url: string = req.originalUrl || req.url || '';
		const queryAt = url.indexOf('?');
		const search = queryAt >= 0 ? url.slice(queryAt + 1) : '';

		// Status goes in the call: Express's redirect() resets a preset status to 302.
		res.redirect(301, mergeRedirectQuery(target, search));
	});
}
