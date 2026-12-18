import { deleteLocalStorage, getLocalStorage, setLocalStorage } from '../../util/data/local_storage';
import { gql } from '@apollo/client';
import { gqlMutate } from '../api';
import { UserAccount } from '../../@types/generated/graphql';
import { v4 as uuid } from 'uuid';
import { getLokiDb, initLokiDb } from '../../db/lokijs';
import { initSolvesCollection } from '../../db/solves/init';
import { isProEnabled } from '../../lib/pro';

export async function initOfflineData(me, callback) {
	const shouldFetch = await shouldFetchDataFromDb(me);
	const offlineData = !shouldFetch;

	if (!offlineData && navigator.onLine) {
		callback(false);
		return;
	}

	// Guard: prevent callback from being called more than once.
	// If loadDatabase takes longer than 2s, fallback timeout fires, then when loadDatabase
	// completes, callback is called again — this would run all init logic twice.
	let callbackFired = false;
	const safeCallback = (passed: boolean) => {
		if (callbackFired) return;
		callbackFired = true;
		callback(passed);
	};

	// If for whatever reason this is not resolved, fallback to db.
	// Large DBs (10K+ solves, multi-MB JSON) can legitimately take seconds to
	// load/parse — a short timeout here misclassifies them as failed and sends
	// the app down the destructive refetch path.
	const fallbackTimeout = setTimeout(async () => {
		safeCallback(false);
	}, 15000);

	initLokiDb({ autoload: false });

	getLokiDb().loadDatabase(undefined, (err) => {
		clearTimeout(fallbackTimeout);

		if (err) {
			console.error('[Offline] loadDatabase error:', err);
		}

		const requiredCollections = ['solves', 'settings', 'sessions'];
		const requiredCollectionsExist = requiredCollections.every((name) => !!getLokiDb().getCollection(name));

		if (!err && requiredCollectionsExist) {
			safeCallback(true);
		} else {
			safeCallback(false);
		}
	});
}

export async function shouldFetchDataFromDb(me: UserAccount): Promise<boolean> {
	if (typeof indexedDB === 'undefined' || typeof localStorage === 'undefined') {
		return true;
	}

	// Basic users don't compare hash with server,
	// always try to load from local IndexedDB
	if (isProEnabled() && !me?.is_pro && !me?.is_premium) {
		setLocalStorage('wasBasicUser', 'true');
		return false;
	}

	// New Pro user (was Basic before) - load local data first, migration will be done
	if (isProEnabled() && (me?.is_pro || me?.is_premium) && getLocalStorage('wasBasicUser') === 'true') {
		return false;
	}

	const offlineHash = getLocalStorage('offlineHash');

	// If both hashes are null/undefined, fetch from server (new user or clean state)
	if (!me.offline_hash && !offlineHash) {
		return true;
	}

	return me.offline_hash !== offlineHash;
}

// Set when this session failed to load/fetch the full dataset. While degraded,
// saveLokiDb refuses to persist: a partial in-RAM DB must never overwrite the
// last good IndexedDB snapshot. updateOfflineHash also stays stale as a result,
// which forces a fresh fetch on the next launch.
let dbLoadDegraded = false;

export function setDbLoadDegraded(value: boolean) {
	dbLoadDegraded = value;
}

const SAVE_TIMEOUT_MS = 30_000;

/**
 * Save LokiJS DB to IndexedDB.
 * Should work for both Basic and Pro users.
 */
export async function saveLokiDb(): Promise<boolean> {
	return new Promise<boolean>((resolve) => {
		try {
			if (dbLoadDegraded) {
				console.warn('[Offline] Degraded session — skipping DB save to protect last good snapshot');
				resolve(false);
				return;
			}

			const db = getLokiDb();
			if (!db || !db.persistenceAdapter) {
				resolve(false);
				return;
			}

			// throttledSaves bypass — prevent queue blockage from previous failed saves
			const origThrottled = db.throttledSaves;
			db.throttledSaves = false;

			// A ceiling for a store that never answers, not an expected duration: a full save
			// (first write, the move from the old store) of 38k solves took 6.4 s in WebKit on a
			// desktop, and a 5 s ceiling skipped the offline hash on that launch.
			const timeout = setTimeout(() => {
				console.warn(`[Offline] DB save timed out after ${SAVE_TIMEOUT_MS / 1000}s`);
				db.throttledSaves = origThrottled;
				resolve(false);
			}, SAVE_TIMEOUT_MS);

			db.saveDatabase((err) => {
				clearTimeout(timeout);
				db.throttledSaves = origThrottled;
				if (err) {
					console.error('[Offline] DB save error:', err);
				}
				resolve(!err);
			});
		} catch (e) {
			console.error('[Offline] DB save exception:', e);
			resolve(false);
		}
	});
}

export async function updateOfflineHash() {
	const dbSaved = await saveLokiDb();

	// Don't update hash if DB couldn't be saved — prevents inconsistency
	if (!dbSaved) {
		console.warn('[Offline] Skipping hash update because DB save failed');
		return;
	}

	const query = gql`
		mutation Mutate($hash: String!) {
			updateOfflineHash(hash: $hash)
		}
	`;

	try {
		const hash = uuid();

		await gqlMutate(query, {
			hash,
		});

		setLocalStorage('offlineHash', hash);
		console.log('[Offline] Hash updated successfully');
	} catch (e) {
		// Offline — hash won't be updated, will retry next time we go online
	}
}

export async function clearOfflineData() {
	console.log('[Offline] clearOfflineData: start');
	return new Promise((resolve) => {
		deleteLocalStorage('offlineHash');
		const db = getLokiDb();
		if (db && db.listCollections().length) {
			db.deleteDatabase(() => {
				console.log('[Offline] clearOfflineData: done');
				resolve(null);
			});
		} else {
			console.log('[Offline] clearOfflineData: nothing to clear');
			resolve(null);
		}
	});
}
