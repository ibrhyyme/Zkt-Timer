import {Capacitor} from '@capacitor/core';
import {isLocalShell} from './api-base';
import {getStore} from '../components/store';

// How long to keep waiting for a solve to finish before restarting anyway. Bounded so
// a stuck flag can never park an update forever; the install goes ahead either way.
const RELOAD_WAIT_TIMEOUT_MS = 60 * 1000;
const RELOAD_POLL_MS = 1000;

/**
 * Holds a reload or restart until the timer is idle.
 *
 * The store update install (util/app-update.ts) restarts the whole app, and doing that
 * under someone mid-solve destroys the one thing this app exists to measure. This only
 * moves the restart by a few seconds, never cancels it.
 */
export async function waitUntilNotSolving(): Promise<void> {
	const deadline = Date.now() + RELOAD_WAIT_TIMEOUT_MS;

	while (Date.now() < deadline) {
		let solving = false;
		try {
			solving = Boolean(getStore()?.getState()?.timer?.solving);
		} catch (e) {
			// No store yet: nothing is being timed, so there is nothing to protect.
		}
		if (!solving) return;

		await new Promise((resolve) => setTimeout(resolve, RELOAD_POLL_MS));
	}
}

// Boot-time duties that only exist in the Faz 2 local-bundle shell. No-op on web
// and on old remote-loading binaries (isLocalShell false), so shipping this via web
// deploy is safe.
export function initNativeShellBoot(): void {
	if (!isLocalShell()) {
		return;
	}

	// On-device DevTools (console + network panels), hidden behind a manual flag so
	// end users never see it. To enable on a device, run in any in-app console (or
	// have the app evaluate): localStorage.setItem('zkt_debug', '1') and restart;
	// remove the key to disable. Loaded dynamically, so it costs nothing when off.
	let debugEnabled = false;
	try {
		debugEnabled = localStorage.getItem('zkt_debug') === '1';
	} catch (e) {}
	if (debugEnabled) {
		import('eruda')
			.then((mod) => {
				const eruda = (mod as any).default || mod;
				eruda.init();
			})
			.catch(() => {});
	}

	// Capgo: confirm this bundle boots successfully. If this call never arrives within
	// appReadyTimeout after an OTA update, the plugin rolls back to the previous bundle
	// (the guard against shipping a broken update).
	//
	// Delivery itself is the plugin's own autoUpdate (atBackground): it downloads on
	// foreground and swaps the bundle when the app goes to the background, never in front
	// of the user. A JS download -> set -> reload used to run here as well. It fetched the
	// same zip a second time and reloaded the WebView seconds into the session; on a slow
	// line that reload landed while a new user was filling in the login form and threw
	// them back to /welcome (measured on a device, 2026-11-29).
	if (Capacitor.isPluginAvailable('CapacitorUpdater')) {
		import('@capgo/capacitor-updater')
			.then(({CapacitorUpdater}) => CapacitorUpdater.notifyAppReady())
			.catch(() => {})
			.then(() => import('./app-update'))
			.then(({checkAppUpdate}) => checkAppUpdate())
			.catch(() => {});
	}

	// One-time anonymous data bridge from the old remote origin (see native-migrate.ts)
	import('./native-migrate')
		.then(({registerMigrationReturnListener, maybeRunNativeMigration}) => {
			registerMigrationReturnListener();
			return maybeRunNativeMigration();
		})
		.catch(() => {});
}
