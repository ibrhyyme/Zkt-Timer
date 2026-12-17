// First: blocked site data would make every later localStorage read throw.
import '../util/storage-fallback';
import '../util/stylesheet-fallback';
import i18n, { i18nReady } from '../i18n/i18n';
import React from 'react';
import 'seedrandom';
import thunk from 'redux-thunk';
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

delete window.__STORE__;

import '../styles/index.scss';
import { mapSingleRoute } from './map_route';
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
						<Switch>{routes.map((route) => mapSingleRoute(route))}</Switch>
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
// gets the page in another language than the one it has saved. Hydrating those throws #418 and
// React draws the page again anyway, so draw it fresh from the start.
function htmlFitsThisPage(container: HTMLElement): boolean {
	return (
		container.hasChildNodes() &&
		container.dataset.lang === i18n.resolvedLanguage &&
		container.dataset.path === encodeURIComponent(window.location.pathname)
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

// LoadingCover comes later in the DOM than the boot cover, so it painted on top at once: its logo
// was not decoded yet (an empty frame) and its spin started over at 0 degrees. On a phone that
// read as the launch logo stuttering. The boot cover now stays on top until the new logo is
// decoded, and the new spin continues from the old one's angle.
function handOffBootCover() {
	const boot = document.getElementById('boot-cover');
	if (!boot) return;
	const next = document.querySelector<HTMLElement>('#app .zt-loading-cover .spin');
	if (!next) {
		boot.remove();
		return;
	}
	boot.style.zIndex = '10000001';
	const [from] = boot.querySelector('.spin')?.getAnimations() ?? [];
	const [to] = next.getAnimations();
	if (from && to) {
		// The boot spin starts late (animation-delay, build-native-bundle.js); without the same
		// delay the new spin would run that much ahead of it.
		to.effect?.updateTiming({ delay: from.effect?.getTiming().delay });
		// On a fast phone (iPhone) the bundle runs before the boot cover is first drawn, so its
		// spin is still pending with no start time. Copying that null froze the new spin at 0
		// degrees for the whole boot; left alone, both start on the same frame.
		if (from.startTime !== null) to.startTime = from.startTime;
	}
	const imgs = Array.from(next.querySelectorAll('img'));
	Promise.all(imgs.map((img) => img.decode().catch(() => undefined))).then(() => boot.remove());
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
