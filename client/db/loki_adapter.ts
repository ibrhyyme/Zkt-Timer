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
 */

const CATALOG_DB = 'LokiCatalog'; // the adapter's own database name and version
const CATALOG_VERSION = 1;

/** The database could not be opened. What it holds is unknown, so nothing may be written over it. */
export class StorageRefusedError extends Error {
	constructor(reason: unknown) {
		super(`IndexedDB refused to open: ${reason}`);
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
	// Set by the adapter's constructor, missing from LokiJS's types.
	declare catalog: {db: IDBDatabase | null} | null;

	private whenOpen(run: () => void, fail: (error: Error) => void) {
		if (this.catalog?.db) {
			run();
			return;
		}
		void catalogProblem().then((problem) => (problem ? fail(problem) : run()));
	}

	loadDatabase(dbname: string, callback: (value: any) => void) {
		this.whenOpen(() => super.loadDatabase(dbname, callback), callback);
	}

	saveDatabase(dbname: string, dbstring: string, callback: (error: any) => void) {
		this.whenOpen(() => super.saveDatabase(dbname, dbstring, callback), callback);
	}

	deleteDatabase(dbname: string, callback: (result: any) => void) {
		this.whenOpen(() => super.deleteDatabase(dbname, callback), callback);
	}

	getDatabaseList(callback: (names: string[]) => void) {
		this.whenOpen(() => super.getDatabaseList(callback), () => callback([]));
	}
}
