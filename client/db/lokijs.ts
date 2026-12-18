import Loki from 'lokijs';
import _ from 'lodash';
import ZktLokiAdapter from './incremental_adapter';

export interface LokiFetchOptions {
	sortBy?: string;
	sortInverse?: boolean;
	limit?: number;
	offset?: number;
}

export interface ExtendedLokiConfigOptions extends Partial<LokiConfigOptions> {
	disableAdapter?: boolean;
}

// Signed-in data and anonymous data live in separate IndexedDB files. They must:
// `shouldFetchDataFromDb` returns false for every Basic user without comparing any
// hash, so a shared database would hand one visitor's anonymous solves to the next
// person who signs in on the same device.
export const MAIN_DB_NAME = 'zkttimer.db';
export const ANON_DB_NAME = 'zkttimer-anon.db';

let db: Loki;
export function initLokiDb(op?: ExtendedLokiConfigOptions, dbName: string = MAIN_DB_NAME) {
	// Eski instance'in autosave timer'ini durdur ve IndexedDB baglantisini kapat
	if (db) {
		db.autosaveDisable();
		if (db.persistenceAdapter && (db.persistenceAdapter as any).closeDatabase) {
			(db.persistenceAdapter as any).closeDatabase();
		}
	}

	let options = undefined;
	let adapter = null;
	let legacyLoaded = false;
	if (op?.disableAdapter) {
		adapter = null;
	} else if (typeof indexedDB !== 'undefined') {
		adapter = new ZktLokiAdapter({onLegacyLoaded: () => (legacyLoaded = true)});
	}

	if (typeof localStorage !== 'undefined') {
		options = {
			adapter,
			autosave: false,
			...op,
		};

		// Remove undefined values only (null must be preserved for adapter: null)
		options = _.omitBy(options, _.isUndefined);
	}

	// Ensure options is an object if it was undefined to avoid passing undefined to Loki constructor if it expects optional
	db = new Loki(dbName, options || {});

	// A database read from the old single-string store is written once to the new one; until
	// then every launch moves it again (incremental_adapter.ts).
	db.on('loaded', () => {
		if (!legacyLoaded) return;
		legacyLoaded = false;
		onLegacyStoreLoaded?.();
	});
}

let onLegacyStoreLoaded: (() => void) | null = null;

/** persist.ts registers the save that finishes the move to the new store. */
export function setLegacyStoreLoadedHandler(fn: () => void) {
	onLegacyStoreLoaded = fn;
}

export function getLokiDb() {
	return db;
}

export function stripLokiJsMetadata(record) {
	const cleanRec = { ...record };
	delete cleanRec['meta'];
	delete cleanRec['$loki'];
	return cleanRec;
}
