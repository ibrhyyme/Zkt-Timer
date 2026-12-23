import React, { ReactNode, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch } from 'react-redux';
import { useLocation } from 'react-router-dom';
import './App.scss';
import Wrapper from './wrapper/Wrapper';
import LoadingCover from './loading_cover/LoadingCover';
import PageSummary from './page_summary/PageSummary';
import Modal from '../common/modal/Modal';
import { initPageTitleBlink } from '../../util/page_title_blink';
import Banned from './banned/Banned';
import TopNav from './top_nav/TopNav';
import Header from './header/Header';
import { initAnonymousAppData, initAppData, setBrowserSessionId } from './init';
import { useGeneral } from '../../util/hooks/useGeneral';
import { useJudgeBoot } from '../../util/hooks/useJudgeBoot';
import { useRedeemReturn } from '../../util/hooks/useRedeemReturn';
import { useMe } from '../../util/hooks/useMe';
import { setGeneral, closeModal } from '../../actions/general';
import { getMe } from '../../actions/account';
import { UserAccount } from '../../../server/schemas/UserAccount.schema';
import { getMe as getMeFromStore, getStore } from '../store';
import { updateThemeColors } from './themes';
import { initSocketIO } from '../../util/socket/socketio';
import AnnouncementCarousel from '../announcements/AnnouncementCarousel';
import { Announcement } from '../../@types/generated/graphql';
import { fetchActiveAnnouncements } from '../../util/announcements';
import PendingSyncBadge from '../common/pending_sync_badge/PendingSyncBadge';
import { initOfflineSyncListener } from './offline-listener';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { App as CapApp } from '@capacitor/app';
import { initPushNotifications } from '../../util/push-notifications';
import { initStatusBar } from '../../util/native-plugins';
import { initViewportLock } from '../../util/viewport-lock';
import { setBackButtonHandle, releaseNativeBackButton } from '../../util/native-back';
import { openInAppBrowser } from '../../util/external-link';
import SwipeBackIndicator from '../common/swipe_back_indicator/SwipeBackIndicator';
import {useSiteConfig} from '../../util/hooks/useSiteConfig';
import MaintenancePage from '../maintenance/MaintenancePage';
import {showNativeToast} from '../../util/native-plugins';
import {preloadTimerSounds} from '../../util/native-audio';
import {initRevenueCat, identifyUser as iapIdentifyUser, logoutRevenueCat} from '../../lib/iap';
import {gqlMutate} from '../api';
import {LinkRevenueCatUserDocument} from '../../@types/generated/graphql';
import {notifyRouteChange} from '../../util/activity-heartbeat';
import {trackVisitorPage} from '../../util/visitor-ping';
import {saveCachedMe, getCachedMe, clearCachedMe} from '../../util/auth/cached-me';
import {clearSessionToken} from '../../util/auth/session-token';
import {isNetworkError} from '../../util/network-error';
import {isLocalShell} from '../../util/api-base';
import {initNativeShellBoot} from '../../util/native-shell-boot';
import {clearSharedFiles} from '../../util/save-file';

interface Props {
	path?: string;
	noPadding?: boolean;
	standalone?: boolean;
	children?: ReactNode;
	hideTopNav?: boolean;
	restricted?: boolean;
}

/**
 * Which account already had its push token registered in this tab.
 *
 * Module scope, not a ref: App remounts (route-level unmount, dev hot reload) and a
 * ref resets with it, so the init ran again on every remount. Keyed by user id so a
 * different account logging in on the same tab still registers its own token.
 */
let pushInitUserId: string | null = null;

/**
 * The account whose local data boot (initAppData) already started in this page. `me` can
 * change before `app_loaded` (a cached identity, then the fresh one from the server), and
 * each change re-runs the boot effect; without this the data boot ran twice.
 */
let bootedUserId: string | null = null;

/**
 * Checks the identity the page is showing against the server: behind the open app on a native
 * launch from the stored identity, and whenever the app comes back to the foreground. A network
 * failure keeps the identity, as an offline launch always has. A real rejection (password
 * changed elsewhere, ban, expired session) clears it and goes to login, the same handling as a
 * rejection at launch.
 */
async function verifyCachedIdentity(dispatch: any): Promise<void> {
	// Asked twice before signing out: the server also answers "nobody" when its account lookup
	// fails for a moment (util/auth.ts getMe), and this runs on every return to the app.
	for (let attempt = 0; attempt < 2; attempt++) {
		if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, IDENTITY_RECHECK_MS));
		let fresh: UserAccount | null;
		try {
			fresh = await withBootAuthTimeout(Promise.resolve(dispatch(getMe({keepOnReject: true}) as any)));
		} catch (err) {
			// Offline, timed out or an unclear failure: keep the identity, the next launch asks again.
			return;
		}
		if (fresh) return;
	}

	localStorage.removeItem('zkt_has_auth');
	clearCachedMe();
	await clearSessionToken();
	window.location.href = '/login?redirect=' + encodeURIComponent(window.location.pathname);
}

const IDENTITY_RECHECK_MS = 3000;

// The native local shell has no SSR, so launch waits on this request before anything shows.
// On a connection that accepts the socket and never answers (wifi without internet) it could
// wait indefinitely behind the loading cover. Past this deadline it counts as a network
// failure, which boots from the cached identity and the local database.
const BOOT_AUTH_TIMEOUT_MS = 12_000;

function withBootAuthTimeout<T>(promise: Promise<T>): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => {
			const err: any = new Error('getMe timed out');
			// Shaped like a fetch failure so isNetworkError takes the offline path
			err.networkError = new Error('timeout');
			reject(err);
		}, BOOT_AUTH_TIMEOUT_MS);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(err) => {
				clearTimeout(timer);
				reject(err);
			}
		);
	});
}

export default function App(props: Props = {}) {
	const { path, standalone, children, hideTopNav, restricted } = props;

	const dispatch = useDispatch();
	const { i18n } = useTranslation();
	const location = useLocation();
	const modals = useGeneral('modals');
	const appLoaded = useGeneral('app_loaded');
	const me = useMe();
	const siteConfig = useSiteConfig();

	const [unseenAnnouncements, setUnseenAnnouncements] = useState<Announcement[]>([]);
	const [loadingAnnouncements, setLoadingAnnouncements] = useState(false);

	// Whether the client-side boot auth attempt (the getMe dispatched in the effect
	// below) has settled. The native local shell boots WITHOUT SSR, so `me` is always
	// null on the first render even for a logged-in user; the restricted-route guard
	// must not redirect to /login while that verdict is still pending. Seeded from
	// appLoaded: App remounts after a page outside it (/welcome, /help), and if a previous
	// mount already booted (redux state survives) there is no pending attempt to wait for.
	const [authResolved, setAuthResolved] = useState<boolean>(() => Boolean(appLoaded));

	// Online score entry: send what a judge typed before the app closed and take
	// them back to their entry card. Does nothing for a member who is not judging.
	useJudgeBoot(me?.id, Boolean(appLoaded));

	// A promo code scanned before signing in: back to it once there is an account.
	useRedeemReturn(me?.id, Boolean(appLoaded));

	// Record a heartbeat for the page the user settles on (debounced in the helper),
	// so short visits between 60s ticks still register in the admin daily breakdown.
	useEffect(() => {
		if (!me?.id) return;
		notifyRouteChange();
	}, [me?.id, location.pathname]);

	// The same for a visitor without an account, as page groups only (admin analytics).
	useEffect(() => {
		trackVisitorPage(location.pathname);
	}, [location.pathname]);

	// Whether the user's theme applies depends on the page and on being signed in
	// (util/themes/theme_lock.ts), so both re-evaluate it: logging in brings the theme back,
	// opening the login scene from the timer pins it to the fixed one.
	useEffect(() => {
		if (!appLoaded) return;
		updateThemeColors();
	}, [appLoaded, location.pathname, me?.id]);

	// Persist the identity snapshot on every successful auth (SSR boot or getMe)
	// so an offline cold start can restore the session from localStorage. The flag
	// keeps future boots on the authenticated path (matters after the Faz 2 session
	// carryover, where login pages never ran on this origin).
	useEffect(() => {
		if (me) {
			saveCachedMe(me);
			try {
				localStorage.setItem('zkt_has_auth', 'true');
			} catch (e) {}
		}
	}, [me]);

	function appInitiated() {
		setBrowserSessionId(dispatch);
		initPageTitleBlink();
		updateThemeColors();
		initOfflineSyncListener(); // Start offline sync listener
		dispatch(setGeneral('app_loaded', true));
		// Decode the inspection calls up front. Not native-only: the same first-play
		// delay this removes on Android exists in any browser.
		preloadTimerSounds();
		// No pinch zoom on iOS Safari, which ignores the viewport meta (feedback 2.0).
		initViewportLock();

		// On native: hide splash screen and initialize native plugins
		if (Capacitor.isNativePlatform()) {
			SplashScreen.hide();
			initStatusBar();
			initRevenueCat(); // Prepare RevenueCat IAP SDK
			initNativeShellBoot(); // Store update check + one-time migration checks
			void clearSharedFiles(); // Files the last session handed to the share sheet
			// Crash reporting, text zoom, deep links and the iOS zoom lock run from the client
			// entry (components/App.tsx), so signed-out pages outside this layout get them too.

			let lastBackPress = 0;

			CapApp.addListener('backButton', () => {
				// If either notch is being touched, ignore back gesture
				if ((window as any).__notchTouchingLeft || (window as any).__notchTouchingRight) return;

				const state = getStore().getState();
				const modals = state?.general?.modals || [];

				if (modals.length > 0) {
					dispatch(closeModal() as any);
				} else if (window.history.length > 1) {
					window.history.back();
				} else {
					// Double back to exit: prevent accidental app closure
					const now = Date.now();
					if (now - lastBackPress < 2000) {
						CapApp.exitApp();
					} else {
						lastBackPress = now;
						showNativeToast('Press back again to exit');
					}
				}
			}).then(setBackButtonHandle);

			// Route external links through openInAppBrowser instead of letting the
			// WebView navigate away from the app shell: hosts in allowNavigation
			// (e.g. WCA) would replace the app in-place with no way back. Capture
			// phase + stopPropagation so per-component handlers don't double-open.
			document.addEventListener(
				'click',
				(e) => {
					const anchor = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
					if (!anchor || anchor.hasAttribute('download')) return;

					const href = anchor.href;
					if (!/^https?:/i.test(href)) return; // keep native handling for mailto:, tel:, etc.

					let url: URL;
					try {
						url = new URL(href);
					} catch (err) {
						return;
					}
					if (url.origin === window.location.origin) return; // in-app links untouched

					// Remote-mode binaries: WCA OAuth must keep navigating the WebView itself
					// (the redirect lands back in the app), but drop the backButton listener
					// so bailing out mid-login still leaves a working hardware back.
					// Local shell: OAuth goes through the external browser + deep link relay,
					// so fall through to openInAppBrowser like any external link.
					if (!isLocalShell() && url.hostname.endsWith('worldcubeassociation.org') && url.pathname.startsWith('/oauth/authorize')) {
						void releaseNativeBackButton();
						return;
					}

					e.preventDefault();
					e.stopPropagation();
					openInAppBrowser(href);
				},
				true
			);
		}
	}

	useEffect(() => {
		if (appLoaded) {
			return;
		}

		if (!me) {
			// Check if user should be authenticated (localStorage flag set during login)
			const hasAuth = typeof window !== 'undefined' && localStorage.getItem('zkt_has_auth');

			// ENHANCEMENT: Always try to fetch 'me' if we are in a PWA context or if we just want to be sure,
			// even if the flag is missing. But to save resources, we usually rely on the flag.
			// However, given the user's issue, let's be more aggressive.

			// Only try to fetch if we have a flag OR if we are in standalone mode (where flag might be lost)
			const isStandalone = typeof window !== 'undefined' && ((window.navigator as any).standalone || window.matchMedia('(display-mode: standalone)').matches);

			// Faz 2 session carryover: the local shell's FIRST boot has an empty
			// localStorage (new origin), but on Android the old zktimer.app session
			// cookie usually still rides along (Apollo credentials:'include'). Try
			// getMe once — success silently restores the account and mints a Bearer
			// token via X-Session-Token. iOS ITP typically blocks the cookie, so
			// those users fall through to anonymous and log in once.
			// The local shell has no SSR, so without this every launch waited a round trip
			// for `me` behind the logo, though users stay signed in for months (E-29).
			const cachedAtLaunch = isLocalShell() && hasAuth ? getCachedMe() : null;
			if (cachedAtLaunch) {
				dispatch({type: 'SET_ME', payload: {me: cachedAtLaunch}});
				setAuthResolved(true);
				void verifyCachedIdentity(dispatch);
				return;
			}

			const carryoverEligible = isLocalShell() && !hasAuth && !localStorage.getItem('zkt_session_carryover_done');
			if (carryoverEligible) {
				localStorage.setItem('zkt_session_carryover_done', '1');
			}

			if (hasAuth || isStandalone || carryoverEligible) {
				// Server couldn't authenticate on SSR, try fetching via API. A network
				// failure with NO cached identity yet (i.e. right after a first login)
				// is retried before falling back: bouncing that user to /login over a
				// one-off fetch hiccup was the iOS post-login bounce. authResolved stays
				// false during retries, so the restricted-route guard keeps waiting.
				const BOOT_RETRY_DELAYS_MS = [1200, 2400];
				const bootAuth = async () => {
					for (let attempt = 0; ; attempt++) {
						try {
							await withBootAuthTimeout(Promise.resolve(dispatch(getMe() as any)));
						} catch (err) {
							// A network failure (offline, or the SW's synthesized 503) is
							// NOT an auth rejection: keep the session flag and boot from
							// the cached identity + local DB instead of bouncing to /login.
							if (isNetworkError(err) && hasAuth) {
								const cachedMe = getCachedMe();
								if (cachedMe) {
									// useEffect([me]) re-runs into initAppData, whose offline
									// fallbacks load settings/sessions/solves from local storage.
									dispatch({type: 'SET_ME', payload: {me: cachedMe}});
									return;
								}
								if (attempt < BOOT_RETRY_DELAYS_MS.length) {
									await new Promise((resolve) => setTimeout(resolve, BOOT_RETRY_DELAYS_MS[attempt]));
									continue;
								}
								// Offline with no snapshot yet: boot anonymous but KEEP the
								// flag so the account is restored on the next online launch.
								initAnonymousAppData(appInitiated);
								return;
							}

							localStorage.removeItem('zkt_has_auth');
							clearCachedMe();
							// AWAIT the wipe: a redirect right after a fire-and-forget clear
							// can cancel the async Preferences.remove and leave a half-wiped
							// zombie state behind.
							await clearSessionToken();
							// If we had a flag and failed, force login.
							if (hasAuth) {
								window.location.href = '/login?redirect=' + encodeURIComponent(window.location.pathname);
							} else {
								initAnonymousAppData(appInitiated);
							}
							return;
						}

						// If me is still null after fetch, auth truly failed
						if (!getMeFromStore()) {
							localStorage.removeItem('zkt_has_auth');
							clearCachedMe();
							// Also drop the stored Bearer token: a stale/revoked token left
							// behind would poison every subsequent boot with the same
							// rejection (the login-bounce loop). Awaited for the same
							// navigation-cancels-async reason as above.
							await clearSessionToken();
							// Only redirect to login if we had a flag. If we were just checking standalone, maybe go to welcome?
							if (hasAuth) {
								window.location.href = '/login?redirect=' + encodeURIComponent(window.location.pathname);
							} else {
								// getMeFromStore being null means we are NOT logged in.
								// This runs unconditionally: skipping it on /welcome left
								// app_loaded false forever, and any route that mounts the
								// LoadingCover would spin with nothing left to finish it.
								initAnonymousAppData(appInitiated);
							}
						}
						// If me exists, useEffect will re-run (me dependency changed)
						return;
					}
				};

				void bootAuth().finally(() => setAuthResolved(true));
				return;
			}

			setAuthResolved(true);
			initAnonymousAppData(appInitiated);
			return;
		}

		setAuthResolved(true);
		if (bootedUserId === me.id) return;
		bootedUserId = me.id;
		initSocketIO();
		initAppData(me, dispatch, appInitiated);
	}, [me]);

	// Push notifications - separate from main init so it works even after login
	useEffect(() => {
		if (!me?.id || pushInitUserId === me.id) return;
		pushInitUserId = me.id;
		initPushNotifications();
	}, [me]);

	// RevenueCat: on login, identify user and set revenuecat_user_id in DB
	const iapLinkedRef = useRef<string | null>(null);
	useEffect(() => {
		if (!Capacitor.isNativePlatform()) return;
		if (me?.id && iapLinkedRef.current !== me.id) {
			const targetId = me.id;
			iapIdentifyUser(targetId)
				.then(() => { iapLinkedRef.current = targetId; })
				.catch(() => {});
			gqlMutate(LinkRevenueCatUserDocument, {}).catch(() => {});
		} else if (!me && iapLinkedRef.current) {
			iapLinkedRef.current = null;
			logoutRevenueCat().catch(() => {});
		}
	}, [me?.id]);

	// Auto-refresh Pro status: update when app comes to foreground.
	// When user backgrounds and returns, subscription status is refreshed.
	useEffect(() => {
		if (!me?.id) return;

		// Offline on return is fine: the next foreground or page load tries again. A session that
		// ended meanwhile goes to login: kept, every save and sync failed behind a signed-in page.
		const refreshMe = () => { void verifyCachedIdentity(dispatch); };

		let nativeListener: {remove: () => void} | null = null;
		const onVisibilityChange = () => { if (!document.hidden) refreshMe(); };
		if (Capacitor.isNativePlatform()) {
			CapApp.addListener('appStateChange', ({isActive}) => {
				if (isActive) refreshMe();
			}).then((l) => { nativeListener = l; }).catch(() => {});
		} else {
			document.addEventListener('visibilitychange', onVisibilityChange);
		}

		return () => {
			if (!Capacitor.isNativePlatform()) {
				document.removeEventListener('visibilitychange', onVisibilityChange);
			}
			if (nativeListener) nativeListener.remove();
		};
	}, [me?.id]);

	// Fetch announcements when user logs in, and again on each page so one published
	// during the visit still shows up. Through the shared one-minute cache, so a page
	// switch inside that minute asks nothing. Skipped while the carousel is open: the
	// loading flag would take it off screen for a frame and reset its place.
	useEffect(() => {
		if (!me || !appLoaded || unseenAnnouncements.length > 0) return;

		let mounted = true;

		const fetchAnnouncements = async () => {
			setLoadingAnnouncements(true);
			try {
				const list = await fetchActiveAnnouncements(`${me.id}|${i18n.language}`);

				if (mounted && list) {
					// Notification-only announcements (showInApp off) still reach the
					// inbox, which runs the same query - they just never take over the
					// screen. Older rows have the field unset, so treat that as on.
					const announcements = list.filter((a) => a?.showInApp !== false);
					if (announcements.length > 0) {
						setUnseenAnnouncements(announcements);
					}
				}
			} finally {
				if (mounted) {
					setLoadingAnnouncements(false);
				}
			}
		};

		fetchAnnouncements();

		return () => {
			mounted = false;
		};
	}, [me?.id, appLoaded, i18n.language, location.pathname]);

	if (typeof window !== 'undefined') {
		if (!me && restricted) {
			// Boot auth attempt still in flight (no SSR on the native local shell, so a
			// logged-in user's first render always has me=null). Redirecting here before
			// the attempt settles bounced every post-login navigation straight back to
			// /login; hold rendering until there is a real verdict.
			if (!authResolved) {
				return null;
			}
			window.location.href = '/login?redirect=' + encodeURIComponent(window.location.pathname);
			return null;
		}
	}

	if (!me && restricted && !standalone) {
		return null;
	}

	if (me?.banned_forever || me?.banned_until) {
		return <Banned />;
	}

	// Maintenance mode — show MaintenancePage to everyone except admins
	// Bypass on login/signup/oauth/admin pages
	const pathname = location.pathname;
	const bypassMaintenance =
		pathname.startsWith('/login') ||
		pathname.startsWith('/signup') ||
		pathname.startsWith('/oauth') ||
		pathname.startsWith('/admin');
	if (siteConfig?.maintenance_mode && !me?.admin && !bypassMaintenance) {
		return <MaintenancePage />;
	}

	if (standalone) {
		return (
			<div className="zt-app-standalone">
				{hideTopNav ? null : <TopNav />}
				{children}
			</div>
		);
	}

	let modalOutput: ReactNode = null;
	if (modals && modals.length) {
		const modalList = [];
		for (let i = 0; i < modals.length; i += 1) {
			const modal = modals[i];

			modalList.push(
				<Modal key={modal.createdAt} zIndex={1000000 + i} {...modal.options}>
					{modal.body}
				</Modal>
			);
		}

		modalOutput = <div className="zt-modal--list">{modalList}</div>;
	}

	const wrapperProps = {
		...props,
		children: null,
	};

	return (
		<>
			<SwipeBackIndicator />
			<Header path={location.pathname} />
			<LoadingCover fadeOut={appLoaded} />
			{modalOutput}
			{unseenAnnouncements.length > 0 && !loadingAnnouncements && (
				<AnnouncementCarousel
					announcements={unseenAnnouncements}
					onClose={() => setUnseenAnnouncements([])}
				/>
			)}
			{appLoaded ? <Wrapper {...wrapperProps}>{children}</Wrapper> : <PageSummary path={location.pathname} />}
			{appLoaded && <PendingSyncBadge />}
		</>
	);
}
