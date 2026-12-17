import LokiIndexDbAdaptor from 'lokijs/src/loki-indexed-adapter.js';

/**
 * LokiJS's IndexedDB adapter, for browsers that refuse to open a database (blocked site data, a
 * damaged store, some in-app browsers). The stock adapter does not handle that at all: an open()
 * that throws took the whole page down from the boot effect (SecurityError, iOS Safari), and a
 * request that fails is rethrown as a bare DOM event from its own handler (the `{"isTrusted":true}`
 * crash group) while the caller waits for a callback that never comes.
 *
 * Here both become an ordinary error passed to the callback. Loki's callers already treat that as
 * "no saved data": the session runs from memory.
 *
 * A read that fails on an open database (iOS WebKit drops its IndexedDB connection now and then)
 * is an error too. The stock adapter answered it with "nothing saved" in loadDatabase, and with
 * `null` in getDatabaseList, which then read `null.length` (the `o.length` crash group, 2026-12-17).
 */

const CATALOG_DB = 'LokiCatalog'; // the adapter's own database name and version
const CATALOG_VERSION = 1;

/** The database could not be opened or read. What it holds is unknown, so nothing may be written over it. */
export class StorageRefusedError extends Error {
	constructor(reason: unknown) {
		super(`IndexedDB refused: ${reason}`);
		this.name = 'StorageRefusedError';
	}
}

/** Opens the catalog once and closes it: null when the adapter can go ahead, else the reason. */
function catalogProblem(): Promise<Error | null> {
	return new Promise((resolve) => {
		const refused = (reason: unknown) => resolve(new StorageRefusedError(reason));
		try {
			const request = indexedDB.open(CATALOG_DB, CATALOG_VERSION);
			let isNew = false;
			request.onupgradeneeded = () => {
				// First visit. Creating the stores is the adapter's job, so leave nothing behind.
				isNew = true;
				request.transaction.abort();
			};
			request.onsuccess = () => {
				request.result.close();
				resolve(null);
			};
			request.onerror = (event) => {
				event.preventDefault();
				if (isNew) resolve(null);
				else refused(request.error);
			};
		} catch (e) {
			refused(e);
		}
	});
}

export default class SafeLokiAdapter extends LokiIndexDbAdaptor {
	private whenOpen(run: () => void, fail: (error: Error) => void) {
		// `catalog` is missing from LokiJS's types. Not a `declare` field: babel (server compile) rejects it.
		if ((this as any).catalog?.db) {
			run();
			return;
		}
		void catalogProblem().then((problem) => (problem ? fail(problem) : run()));
	}

	/** The catalog once it is open; until then the stock method opens it and calls ours again. */
	private openCatalog(): any {
		const catalog = (this as any).catalog;
		return catalog?.db ? catalog : null;
	}

	loadDatabase(dbname: string, callback: (value: any) => void) {
		this.whenOpen(() => {
			const catalog = this.openCatalog();
			if (!catalog) {
				super.loadDatabase(dbname, callback);
				return;
			}
			// The stock getAppKey answers a failed read like a missing key: a saved database that
			// could not be read would load as an empty one and be saved over.
			const refused = (reason: unknown) => callback(new StorageRefusedError(reason));
			try {
				const request = catalog.db
					.transaction(['LokiAKV'], 'readonly')
					.objectStore('LokiAKV')
					.index('appkey')
					.get(`${(this as any).app},${dbname}`);
				request.onsuccess = () => callback(request.result ? request.result.val : null);
				request.onerror = (event: Event) => {
					event.preventDefault();
					refused(request.error);
				};
			} catch (e) {
				refused(e); // the connection is closing or gone
			}
		}, callback);
	}

	saveDatabase(dbname: string, dbstring: string, callback: (error: any) => void) {
		this.whenOpen(() => super.saveDatabase(dbname, dbstring, callback), callback);
	}

	deleteDatabase(dbname: string, callback: (result: any) => void) {
		this.whenOpen(() => super.deleteDatabase(dbname, callback), callback);
	}

	getDatabaseList(callback: (names: string[]) => void) {
		this.whenOpen(() => {
			const catalog = this.openCatalog();
			if (!catalog) {
				super.getDatabaseList(callback);
				return;
			}
			try {
				// A failed cursor answers null, and a damaged store can hand over a null row (Opera,
				// 2026-12-17): the adapter never writes one. The list only opens the catalog at boot.
				catalog.getAppKeys((this as any).app, (rows: ({key: string} | null)[] | null) =>
					callback(rows ? rows.flatMap((r) => (r ? [r.key] : [])) : [])
				);
			} catch {
				callback([]); // the connection is closing or gone
			}
		}, () => callback([]));
	}
}
