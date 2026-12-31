// First: blocked site data would make every later localStorage read throw.
import '../util/storage-fallback';
import '../util/stylesheet-fallback';
import '../util/at-fallback';
import i18n, { i18nReady } from '../i18n/i18n';
import React from 'react';
import 'seedrandom';
import { thunk } from 'redux-thunk';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { initCrashlytics, lockTextZoom } from '../util/native-plugins';
import { initDeepLinkHandler } from '../util/deep-link';
import { initIosSafeArea } from '../util/ios-safe-area';
import { clearAbandonedDownloads } from '../util/ota-abandoned-downloads';
import promise from 'redux-promise-middleware';
import { applyMiddleware, createStore } from 'redux';
import { Provider } from 'react-redux';
// Force HMR check
import { Route, Switch, useLocation, BrowserRouter as Router } from 'react-router-dom';
import { routes } from './layout/Routes';
import reducers from '../reducers/reducers';
import { setStore } from './store';
import { initApollo } from './api';
import { installGlobalErrorHandlers, reportClientError } from '../util/crash/report';
import CrashBoundary from './common/crash_boundary/CrashBoundary';
import SignInApart from './layout/guest_ad/SignInApart';

import 'react-toastify/dist/ReactToastify.css';

// Our own error reporting (POST /api/client-crash), installed before anything else runs.
installGlobalErrorHandlers();

// Guard the parse: a shell served without SSR state (e.g. the SW's offline
// fallback page) must still boot the app instead of crashing the bundle.
let preloadedState = {};
try {
	preloadedState = JSON.parse(window.__STORE__ || '{}');
} catch (e) {
	console.warn('Invalid __STORE__, booting with empty state');
}
const store = createStore(reducers, preloadedState, applyMiddleware(promise(), thunk));

const apolloClient = initApollo();
setStore(store);
setRoutePaths(routes.map((route) => route.path));

delete window.__STORE__;

import '../styles/index.scss';
import { mapSingleRoute } from './map_route';
import { setRoutePaths } from '../util/open_route';
import { ApolloProvider } from '@apollo/client';
import { DataProvider } from '../providers/DataProvider';

// No third-party error reporting. The Sentry init that stood here sent every
// page view and error to CubeDesk's Sentry organisation (inherited with the
// fork) and was removed on 2026-10-26. Errors now go to our own server only:
// CrashBoundary below and the window handlers above (see the client-crash skill).

const tree = (
	<CrashBoundary>
		<ApolloProvider client={apolloClient}>
			<Provider store={store as any}>
				<Router>
					<DataProvider>
						<SignInApart>
							<Switch>{routes.map((route) => mapSingleRoute(route))}</Switch>
						</SignInApart>
					</DataProvider>
				</Router>
			</Provider>
		</ApolloProvider>
	</CrashBoundary>
);

// The native bundle's generated index.html ships an empty #app (no SSR).
// React 17's hydrate() quietly rendered into it; React 19's hydrateRoot() would
// report a hydration error and re-render the whole tree on every launch.
// Waits for the language file: the server rendered in that language, and hydrating with
// the English fallback would not match its markup.
i18nReady.then(mount);

// The HTML can be someone else's: offline, the service worker answers any address with the
// cached /timer, and a browser that lost the language cookie (Safari drops it after 7 days)
// gets the page in another language than the one it has saved. Or it is from before a deploy (a
// restored tab, the CDN's copy) while the bundle, whose file name never changes, is the new one.
// Hydrating those throws #418 and React draws the page again anyway, so draw it fresh from the start.
function htmlFitsThisPage(container: HTMLElement): boolean {
	return (
		container.hasChildNodes() &&
		container.dataset.lang === i18n.resolvedLanguage &&
		container.dataset.path === encodeURIComponent(window.location.pathname) &&
		container.dataset.release === process.env.RELEASE_NAME
	);
}

function mount() {
	const container = document.getElementById('app');
	if (htmlFitsThisPage(container)) {
		hydrateRoot(container, tree, {
			// React's own reporting (window.reportError) leaves out which component it was.
			onRecoverableError: (error, info) => {
				console.error(error);
				reportClientError('error', error, info.componentStack);
			},
		});
	} else {
		const root = createRoot(container);
		flushSync(() => root.render(tree));
		// The shell's static boot cover (build-native-bundle.js) stands in until the first page is
		// on screen. Removed here rather than in a layout, because routes outside the App shell
		// (/welcome for every signed-out user) never mount LoadingCover.
		handOffBootCover();
		// Capgo: the bundle booted. Sent here for the same reason: from the App layout alone, a
		// session that stayed on /welcome past appReadyTimeout had its fresh OTA rolled back.
		if (Capacitor.isPluginAvailable('CapacitorUpdater')) {
			import('@capgo/capacitor-updater')
				.then(async ({ CapacitorUpdater }) => {
					await CapacitorUpdater.notifyAppReady();
					// iOS only: that is where the stuck download was seen (see the helper).
					if (Capacitor.getPlatform() === 'ios') await clearAbandonedDownloads(CapacitorUpdater);
				})
				.catch(() => {});
		}
	}
}

// When the first page has a LoadingCover, that one takes the boot cover over as its background and
// logo and removes it with itself (LoadingCover.tsx). The launch logo is one element from the first
// paint until the app opens, so nothing can blink, restart or freeze in between.
function handOffBootCover() {
	if (document.querySelector('#app .zt-loading-cover')) return;
	document.getElementById('boot-cover')?.remove();
}

// Native setup that needs no account or app state. It used to sit in the App layout's boot,
// which signed-out pages (/welcome) never run: crashes there went unreported, system font
// scaling broke their layout and a cold-start zkttimer:// link was dropped.
if (Capacitor.isNativePlatform()) {
	initIosSafeArea(); // UIKit insets into --safe-area-inset-* (WebKit can leave env() at 0)
	initCrashlytics(); // Native crash reporting (our own Firebase project)
	lockTextZoom();
	initDeepLinkHandler(); // zkttimer:// OAuth relay + migrate bridge (local shell)
	// Block iOS WKWebView pinch-to-zoom
	if (Capacitor.getPlatform() === 'ios') {
		document.addEventListener('gesturestart', (e) => e.preventDefault());
		document.addEventListener('gesturechange', (e) => e.preventDefault());
	}
}
/* eslint-enable */
