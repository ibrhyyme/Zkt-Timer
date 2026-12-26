import IncrementalIndexedDBAdapter from 'lokijs/src/incremental-indexeddb-adapter.js';
import {deleteLegacyDatabase, readLegacyDatabase, StorageRefusedError} from './loki_adapter';

/**
 * The local database's IndexedDB store: LokiJS's own incremental adapter, which keeps each
 * collection in chunks of 100 documents and writes only the chunks that changed.
 *
 * Why. The old adapter (loki_adapter.ts) stores the whole database as ONE string: every save
 * builds it, every launch parses it. With 38k solves (25k smart) that string was 86 MB and the
 * launch peak in WebKit passed the 2048 MB iOS gives the app's web view, which killed and
 * reloaded the app in a loop (2026-12-18, solve-sync skill).
 *
 * What this class adds to the stock adapter:
 * - The old adapter's protections (loki_adapter.ts): a database that cannot be opened or read
 *   answers StorageRefusedError, never "nothing saved", and nothing is thrown at the caller.
 * - One operation at a time. The stock adapter throws when a save, load or delete starts while
 *   another runs; a logout whose delete was refused that way would leave the previous account's
 *   data on the device.
 * - The move from the old store. An empty store falls back to the old copy, which is never
 *   changed by this class (it stays as a backup until a later release removes it; a deliberate
 *   wipe removes both). The first save after that is a full one, in a single transaction, so
 *   an interrupted move leaves the new store empty and the next launch moves it again.
 * - A collection that was dropped and recreated (initSolvesCollection(true), the settings and
 *   stat cache collections on every launch) gets a full save when it holds fewer ids than the
 *   store: an incremental save would leave the old collection's higher chunks in place, and the
 *   next launch would load them back.
 * - A connection the system closed (iOS does it to an app that slept in the background) is
 *   replaced and the save repeated. The stock adapter keeps the dead connection, so no save
 *   worked again until the app was restarted.
 */

const STORE = 'LokiIncrementalData';
/** A version id no stored database can have: the next save compares unequal and writes everything. */
const FORCE_FULL_SAVE = '__zkt_full_save__';

export interface ZktLokiAdapterOptions {
	/** The database came from the old store; it must be saved once to finish the move. */
	onLegacyLoaded?: () => void;
}

function asRefusal(reason: unknown): StorageRefusedError {
	if (reason instanceof StorageRefusedError) return reason;
	const target = (reason as any)?.target;
	return new StorageRefusedError(target?.error ?? reason);
}

export default class ZktLokiAdapter extends IncrementalIndexedDBAdapter {
	private queue: Array<(done: () => void) => void> = [];
	private running = false;
	private opening: Array<(error: Error | null) => void> | null = null;
	/** maxId of each collection as last read from or written to the store. */
	private storedMaxIds: Record<string, number> = {};
	private fullSaveNeeded = false;
	private zktOptions: ZktLokiAdapterOptions;

	constructor(options: ZktLokiAdapterOptions = {}) {
		super();
		this.zktOptions = options;
	}

	/** Runs operations one after another. */
	private enqueue(op: (done: () => void) => void) {
		this.queue.push(op);
		if (!this.running) this.next();
	}

	private next() {
		const op = this.queue.shift();
		if (!op) {
			this.running = false;
			return;
		}
		this.running = true;
		let finished = false;
		op(() => {
			if (finished) return;
			finished = true;
			this.next();
		});
	}

	/** Replaces the stock opener: refusals become StorageRefusedError and nothing throws. */
	_initializeIDB(dbname: string, onError: (error: Error) => void, onSuccess: () => void) {
		if ((this as any).idb) {
			onSuccess();
			return;
		}
		const waiter = (error: Error | null) => (error ? onError(error) : onSuccess());
		if (this.opening) {
			this.opening.push(waiter);
			return;
		}
		this.opening = [waiter];
		const settle = (error: Error | null) => {
			const waiters = this.opening || [];
			this.opening = null;
			waiters.forEach((w) => w(error));
		};

		try {
			const request = indexedDB.open(dbname, 1);
			request.onupgradeneeded = (event) => {
				if (event.oldVersion < 1) request.result.createObjectStore(STORE, {keyPath: 'key'});
			};
			request.onsuccess = () => {
				const db = request.result;
				if (!db.objectStoreNames.contains(STORE)) {
					// Someone else made a database by this name. It holds nothing of ours.
					db.close();
					try {
						indexedDB.deleteDatabase(dbname);
					} catch {}
					settle(new StorageRefusedError(`${dbname} has no ${STORE} store`));
					return;
				}
				db.onversionchange = () => {
					// Another connection deletes the database (a logout in this page or another
					// tab): let it, and open again on the next operation.
					db.close();
					if ((this as any).idb === db) (this as any).idb = null;
				};
				db.onclose = () => {
					if ((this as any).idb === db) (this as any).idb = null;
				};
				// When the connection is lost, the stock save aborts a transaction that is already
				// over. That throws out of its event handler; report the failure to it instead.
				const transaction = db.transaction.bind(db);
				db.transaction = (...args: Parameters<IDBDatabase['transaction']>) => {
					const tx = transaction(...args);
					const abort = tx.abort.bind(tx);
					tx.abort = () => {
						try {
							abort();
						} catch {
							tx.onabort?.(new Event('abort'));
						}
					};
					return tx;
				};
				(this as any).idb = db;
				settle(null);
			};
			request.onerror = (event) => {
				event.preventDefault();
				settle(asRefusal(request.error));
			};
			// onblocked: the open goes ahead once the other connection closes.
		} catch (e) {
			settle(asRefusal(e));
		}
	}

	/** A failed read is a refusal; only an unreadable chunk (damaged data) stays a plain error. */
	_getAllChunks(dbname: string, callback: (result: any) => void) {
		const answer = (result: any) => {
			if (Array.isArray(result) || result instanceof SyntaxError || result instanceof TypeError) {
				callback(result);
			} else {
				callback(asRefusal(result));
			}
		};
		try {
			super._getAllChunks(dbname, answer);
		} catch (e) {
			answer(e); // the connection is closing or gone
		}
	}

	loadDatabase(dbname: string, callback: (value: any) => void) {
		this.enqueue((done) => {
			const finish = (value: any) => {
				done();
				callback(value);
			};
			this._initializeIDB(dbname, finish, () => {
				try {
					super.loadDatabase(dbname, (value: any) => {
						if (value === null) {
							this.loadLegacy(dbname, finish);
							return;
						}
						if (value && !(value instanceof Error) && Array.isArray(value.collections)) {
							this.storedMaxIds = {};
							for (const c of value.collections) this.storedMaxIds[c.name] = c.maxId || 0;
						}
						finish(value);
					});
				} catch (e) {
					(this as any).operationInProgress = false;
					finish(asRefusal(e));
				}
			});
		});
	}

	/** The new store is empty: hand over the old adapter's copy, if there is one. */
	private loadLegacy(dbname: string, finish: (value: any) => void) {
		readLegacyDatabase(dbname, (value) => {
			if (value instanceof Error) {
				// The data may be in there. Answering "nothing saved" would let this launch
				// write an empty store, and the old copy would never be moved.
				finish(asRefusal(value));
				return;
			}
			if (typeof value === 'string') {
				this.fullSaveNeeded = true;
				this.zktOptions.onLegacyLoaded?.();
			}
			finish(value);
		});
	}

	saveDatabase(dbname: string, getLokiCopy: () => any, callback: (error?: any) => void) {
		this.enqueue((done) => {
			const finish = (error?: any) => {
				done();
				callback(error ? (error instanceof Error ? error : asRefusal(error)) : error);
			};
			// Opened before the copy is taken: the copy clears Loki's dirty marks, which Loki
			// only restores when the save reports an error after that.
			this._initializeIDB(dbname, finish, () => {
				try {
					const copy = getLokiCopy();
					const maxIds: Record<string, number> = {};
					for (const c of copy?.collections || []) maxIds[c.name] = c.maxId || 0;
					const shrunk = Object.keys(maxIds).some(
						(name) => name in this.storedMaxIds && maxIds[name] < this.storedMaxIds[name]
					);
					if (this.fullSaveNeeded || shrunk) {
						(this as any)._prevLokiVersionId = FORCE_FULL_SAVE;
					}
					let copyUsed = false; // writing empties the copy, so it can be written only once
					const write = (canRetry: boolean) => {
						let answered = false; // the stock save reports a failure up to three times
						const written = (error?: any) => {
							if (answered) return;
							answered = true;
							if (!error) {
								this.fullSaveNeeded = false;
								// Names that left the database keep their entry: their chunks stay in the store.
								Object.assign(this.storedMaxIds, maxIds);
								finish();
								return;
							}
							this.closeDatabase(); // it may be dead; the next operation opens a new one
							if (canRetry && !copyUsed) this._initializeIDB(dbname, finish, () => write(false));
							else finish(error);
						};
						try {
							super.saveDatabase(dbname, () => {
								copyUsed = true;
								return copy;
							}, written);
						} catch (e) {
							(this as any).operationInProgress = false;
							written(e);
						}
					};
					write(true);
				} catch (e) {
					(this as any).operationInProgress = false;
					finish(asRefusal(e));
				}
			});
		});
	}

	/** Removes the database from both stores: a wipe (logout, account deletion) must leave no backup behind. */
	deleteDatabase(dbname: string, callback: (result: any) => void) {
		this.enqueue((done) => {
			const finish = (result: any) => {
				done();
				callback(result);
			};
			this.storedMaxIds = {};
			this.fullSaveNeeded = false;
			try {
				super.deleteDatabase(dbname, (result: any) => {
					deleteLegacyDatabase(dbname, () => finish(result));
				});
			} catch (e) {
				(this as any).operationInProgress = false;
				deleteLegacyDatabase(dbname, () => finish(asRefusal(e)));
			}
		});
	}

	/** initLokiDb closes the previous instance's connection with this. */
	closeDatabase() {
		const db = (this as any).idb;
		if (db) {
			db.close();
			(this as any).idb = null;
		}
	}
}
