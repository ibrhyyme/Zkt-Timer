import { createPersistScheduler, PersistScheduler } from './persist-scheduler';
import { saveLokiDb, updateOfflineHash } from '../components/layout/offline';
import { canReadSync } from '../lib/sync-gate';
import { getStore } from '../components/store';
import { onVisibilityChange } from '../util/app-visibility';
import { afterNextPaint } from '../util/after-paint';
import { setLegacyStoreLoadedHandler } from './lokijs';

// The one way a data change gets written to IndexedDB (and, for Pro, announced to other
// devices through the offline hash). Timing rules and the reasons for them are in
// persist-scheduler.ts.

let scheduler: PersistScheduler | null = null;
let lifecycleBound = false;

function runIdle(fn: () => void) {
	const ric = typeof window !== 'undefined' ? (window as any).requestIdleCallback : undefined;
	if (typeof ric === 'function') {
		ric(fn, {timeout: 1000});
	} else {
		// Safari and the iOS app have no requestIdleCallback. A bare zero timeout could run
		// before the frame that shows the change, holding it for the length of the write.
		afterNextPaint(fn);
	}
}

function getScheduler(): PersistScheduler {
	if (!scheduler) {
		scheduler = createPersistScheduler({
			save: () => saveLokiDb(),
			saveAndHash: () => updateOfflineHash(),
			wantsHash: () => canReadSync(),
			isSolving: () => {
				try {
					return Boolean(getStore()?.getState()?.timer?.solving);
				} catch {
					return false;
				}
			},
			now: () => Date.now(),
			setTimer: (fn, ms) => setTimeout(fn, ms),
			clearTimer: (handle) => clearTimeout(handle),
			runIdle,
		});
	}
	return scheduler;
}

/**
 * Leaving the page is the moment everything pending has to go out: on mobile the app may
 * be killed from the background without another chance.
 */
function bindLifecycle() {
	if (lifecycleBound || typeof window === 'undefined') return;
	lifecycleBound = true;

	onVisibilityChange((visible) => {
		if (!visible) void flushPersist();
	});
	window.addEventListener('pagehide', () => {
		void flushPersist();
	});
}

/** A change was made to local data. `destructive` for deletions and merges. */
export function requestPersist(opts: {destructive?: boolean; localOnly?: boolean} = {}): Promise<void> {
	if (typeof window === 'undefined') {
		return Promise.resolve();
	}
	bindLifecycle();
	return getScheduler().request(opts);
}

/**
 * Write now and send a new offline hash (Pro), through the scheduler, so a save it already
 * has pending is folded into this one. The boot called updateOfflineHash() directly and wrote
 * the whole database twice within half a second; with a large history (38k solves, 86 MB)
 * that spike passed the 2 GB an iPhone gives the app's web view, which killed and reloaded it
 * in a loop (2026-12-18).
 */
export function persistWithHash(): Promise<void> {
	return requestPersist({destructive: true});
}

// A database loaded from the old single-string store is written to the chunked one at the
// next quiet moment; until that save completes, each launch reads the old copy again.
setLegacyStoreLoadedHandler(() => void requestPersist({localOnly: true}));

/** Write whatever is pending now (before a reload, when the page is hidden). */
export function flushPersist(): Promise<void> {
	if (!scheduler) {
		return Promise.resolve();
	}
	return scheduler.flush();
}

/**
 * Drop whatever is pending. Logout and account deletion wipe the database next; a save
 * still queued would write the previous account's data back into it.
 */
export function cancelPersist(): void {
	scheduler?.cancel();
}
