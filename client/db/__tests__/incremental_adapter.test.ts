/**
 * The chunked store (incremental_adapter.ts) and the move to it from the old single-string store.
 * No solve may be lost: not by the move, not by a move that is cut short, not by a store that
 * cannot be read. Runs against fake-indexeddb, a full in-memory IndexedDB.
 */
import Loki from 'lokijs';
import {IDBFactory, IDBKeyRange} from 'fake-indexeddb';
import ZktLokiAdapter from '../incremental_adapter';
import {getLokiDb, initLokiDb} from '../lokijs';
import SafeLokiAdapter, {readLegacyDatabase, StorageRefusedError} from '../loki_adapter';

const DB = 'zkttimer.db';

beforeEach(() => {
	(global as any).indexedDB = new IDBFactory();
	(global as any).IDBKeyRange = IDBKeyRange;
});

afterEach(() => {
	delete (global as any).indexedDB;
	delete (global as any).IDBKeyRange;
});

function solves(n: number, from = 0) {
	return Array.from({length: n}, (_, i) => ({id: `s${from + i}`, time: from + i, smart_turns: 'R U R\''.repeat(20)}));
}

function newDb(adapter: any) {
	return new Loki(DB, {adapter, autosave: false} as any);
}

function load(db: Loki): Promise<any> {
	return new Promise((resolve) => db.loadDatabase(undefined as any, resolve));
}

function save(db: Loki): Promise<any> {
	return new Promise((resolve) => db.saveDatabase(resolve));
}

function ids(db: Loki, name = 'solves'): string[] {
	return (db.getCollection(name)?.find() || []).map((s: any) => s.id).sort();
}

/** A device on the old adapter: one string in LokiCatalog. */
async function writeLegacy(n: number) {
	const adapter = new SafeLokiAdapter();
	// The old boot opened the catalog first (initAdapterCatalog): the stock first save fails.
	await new Promise((resolve) => adapter.getDatabaseList(resolve));
	const db = newDb(adapter);
	db.addCollection('solves', {unique: ['id']}).insert(solves(n));
	db.addCollection('sessions').insert({id: 'main'});
	expect(await save(db)).toBeFalsy();
	(db.persistenceAdapter as any).closeDatabase();
}

function legacyString(): Promise<any> {
	return new Promise((resolve) => readLegacyDatabase(DB, resolve));
}

/** A fresh launch: new adapter instance, nothing in memory. */
async function launch(onLegacyLoaded?: () => void) {
	const adapter = new ZktLokiAdapter({onLegacyLoaded});
	const db = newDb(adapter);
	const err = await load(db);
	return {db, adapter, err};
}

describe('the chunked store', () => {
	it('keeps inserts, edits and deletions across launches', async () => {
		const first = await launch();
		expect(first.err).toBeNull();
		const col = first.db.addCollection('solves', {unique: ['id']});
		col.insert(solves(350));
		expect(await save(first.db)).toBeFalsy();

		const edited: any = col.findOne({id: 's120'});
		edited.time = -1;
		col.update(edited);
		col.remove(col.findOne({id: 's5'}));
		col.insert(solves(2, 1000));
		expect(await save(first.db)).toBeFalsy();
		first.adapter.closeDatabase();

		const second = await launch();
		expect(second.err).toBeNull();
		expect(second.db.getCollection('solves').count()).toBe(351);
		expect(second.db.getCollection('solves').findOne({id: 's120'}).time).toBe(-1);
		expect(second.db.getCollection('solves').findOne({id: 's5'})).toBeNull();
		expect(second.db.getCollection('solves').findOne({id: 's1001'})).toBeTruthy();
	});

	it('writes only the chunks that changed', async () => {
		const first = await launch();
		first.db.addCollection('solves').insert(solves(1000));
		await save(first.db);

		const puts: string[] = [];
		const realTransaction = (first.adapter as any).idb.transaction.bind((first.adapter as any).idb);
		(first.adapter as any).idb.transaction = (...args: any[]) => {
			const tx = realTransaction(...args);
			const store = tx.objectStore('LokiIncrementalData');
			const put = store.put.bind(store);
			store.put = (value: any) => {
				puts.push(value.key);
				return put(value);
			};
			tx.objectStore = () => store;
			return tx;
		};
		const col = first.db.getCollection('solves');
		const doc = col.findOne({id: 's555'});
		doc.time = 0;
		col.update(doc);
		await save(first.db);
		expect(puts.sort()).toEqual(['loki', 'solves.chunk.5', 'solves.metadata']);
	});

	it('does not bring back a dropped collection that held more ids', async () => {
		const first = await launch();
		first.db.addCollection('solves').insert(solves(450));
		await save(first.db);

		// initSolvesCollection(true): drop and recreate with fewer solves.
		first.db.removeCollection('solves');
		first.db.addCollection('solves').insert(solves(30, 5000));
		expect(await save(first.db)).toBeFalsy();
		first.adapter.closeDatabase();

		const second = await launch();
		expect(ids(second.db)).toEqual(solves(30, 5000).map((s) => s.id).sort());
	});

	it('runs operations one at a time instead of throwing', async () => {
		const {db} = await launch();
		db.addCollection('solves').insert(solves(300));
		db.throttledSaves = false; // saveLokiDb turns Loki's own queue off
		const results = await Promise.all([save(db), save(db), save(db)]);
		expect(results.every((e) => !e)).toBe(true);
	});
});

describe('the move from the old store', () => {
	it('loads the old copy, writes it to the new store and keeps the old one', async () => {
		await writeLegacy(420);
		const moved = jest.fn();
		const first = await launch(moved);
		expect(first.err).toBeNull();
		expect(moved).toHaveBeenCalledTimes(1);
		expect(first.db.getCollection('solves').count()).toBe(420);

		// Nothing changed after the load: the save must still be a full one.
		expect(await save(first.db)).toBeFalsy();
		first.adapter.closeDatabase();

		const again = jest.fn();
		const second = await launch(again);
		expect(again).not.toHaveBeenCalled();
		expect(ids(second.db)).toEqual(solves(420).map((s) => s.id).sort());
		expect(second.db.getCollection('sessions').count()).toBe(1);
		expect(typeof (await legacyString())).toBe('string'); // the backup stays
	});

	it('starts over from the old copy when the move is cut short', async () => {
		await writeLegacy(420);

		// App closed before the save.
		const closed = await launch();
		closed.adapter.closeDatabase();

		// The save fails half-way (full disk, the app killed mid-write).
		const failing = await launch();
		let chunks = 0;
		const getChunk = (failing.adapter as any)._getChunk.bind(failing.adapter);
		(failing.adapter as any)._getChunk = (...args: any[]) => {
			if (++chunks === 3) throw new Error('QuotaExceededError');
			return getChunk(...args);
		};
		expect(await save(failing.db)).toBeTruthy();
		failing.adapter.closeDatabase();

		const moved = jest.fn();
		const next = await launch(moved);
		expect(moved).toHaveBeenCalledTimes(1);
		expect(next.db.getCollection('solves').count()).toBe(420);
		expect(await save(next.db)).toBeFalsy();
		next.adapter.closeDatabase();

		const done = await launch();
		expect(done.db.getCollection('solves').count()).toBe(420);
	});

	it('keeps solves made before the move was saved', async () => {
		await writeLegacy(100);
		const first = await launch();
		first.db.getCollection('solves').insert(solves(1, 9000));
		expect(await save(first.db)).toBeFalsy();
		first.adapter.closeDatabase();

		const second = await launch();
		expect(second.db.getCollection('solves').count()).toBe(101);
	});

	it('is a refusal, not an empty database, when the old copy cannot be read', async () => {
		await writeLegacy(50);
		const factory = (global as any).indexedDB;
		const open = factory.open.bind(factory);
		factory.open = (name: string, version?: number) => {
			if (name !== 'LokiCatalog') return open(name, version);
			const request: any = {error: new Error('Connection to Indexed Database server lost')};
			setTimeout(() => request.onerror({target: request, preventDefault() {}}), 0);
			return request;
		};
		const {err} = await launch();
		expect(err).toBeInstanceOf(StorageRefusedError);
	});

	it('removes both copies on a wipe (logout)', async () => {
		await writeLegacy(30);
		const first = await launch();
		await save(first.db);
		await new Promise((resolve) => first.db.deleteDatabase(resolve));

		expect(await legacyString()).toBeNull();
		const after = await launch();
		expect(after.err).toBeNull();
		expect(after.db.getCollection('solves')).toBeNull();
	});
});

describe('a store that cannot be used', () => {
	it('open() throws: every call answers with a refusal', async () => {
		(global as any).indexedDB = {
			open: () => {
				throw new Error('IDBFactory.open() called in an invalid security context');
			},
		};
		const {db, adapter, err} = await launch();
		expect(err).toBeInstanceOf(StorageRefusedError);
		expect(db.addCollection('solves').insert({id: 'a'})).toBeTruthy();
		expect(await save(db)).toBeInstanceOf(StorageRefusedError);
		expect(await new Promise((r) => adapter.deleteDatabase(DB, r))).toBeInstanceOf(StorageRefusedError);
	});

	it('a read that fails on an open database is a refusal, and the old copy is not consulted', async () => {
		const first = await launch();
		first.db.addCollection('solves').insert(solves(10));
		await save(first.db);

		const adapter = new ZktLokiAdapter();
		const db = newDb(adapter);
		await new Promise<void>((resolve) => (adapter as any)._initializeIDB(DB, resolve, resolve));
		(adapter as any).idb.transaction = () => {
			throw new Error('InvalidStateError: The database connection is closing.');
		};
		const legacy = jest.spyOn(SafeLokiAdapter.prototype, 'loadDatabase');
		expect(await load(db)).toBeInstanceOf(StorageRefusedError);
		expect(legacy).not.toHaveBeenCalled();
		legacy.mockRestore();
	});

	it('no IndexedDB at all (iOS Lockdown Mode): the database is still made and answers with a refusal', async () => {
		delete (global as any).indexedDB;
		(global as any).localStorage = {};
		try {
			initLokiDb({autoload: false});
			const db = getLokiDb();
			expect(await load(db)).toBeInstanceOf(StorageRefusedError);
			db.addCollection('solves').insert({id: 'a'});
			expect(await save(db)).toBeInstanceOf(StorageRefusedError);
		} finally {
			delete (global as any).localStorage;
		}
	});
});

/**
 * iOS cuts the connection of an app that slept in the background for hours. The stock adapter kept
 * the dead connection, so every later save of that session failed (crash group "Failed to execute
 * 'abort' on 'IDBTransaction'", 2026-12-26).
 */
describe('a connection the system closed', () => {
	async function reread() {
		const {db} = await launch();
		return ids(db);
	}

	it('saves through a new connection when the old one is closed', async () => {
		const {db, adapter} = await launch();
		db.addCollection('solves', {unique: ['id']}).insert(solves(150));
		expect(await save(db)).toBeFalsy();

		(adapter as any).idb.close();
		db.getCollection('solves').insert(solves(1, 9000));
		expect(await save(db)).toBeFalsy();
		expect(await reread()).toContain('s9000');
	});

	it('saves through a new connection when a read inside the save fails', async () => {
		const {db, adapter} = await launch();
		db.addCollection('solves', {unique: ['id']}).insert(solves(150));
		expect(await save(db)).toBeFalsy();

		// WebKit: the transaction is already finished when its request reports the loss.
		(adapter as any).idb.transaction = () => {
			const tx: any = {
				abort() {
					throw new Error("Failed to execute 'abort' on 'IDBTransaction': The transaction is inactive or finished.");
				},
				objectStore: () => ({
					get: () => {
						const request: any = {};
						setTimeout(() => {
							const event = {target: request};
							try {
								request.onerror(event);
							} catch {} // the uncaught error of the report
							tx.onerror(event);
							tx.onabort(event);
						}, 0);
						return request;
					},
				}),
			};
			return tx;
		};
		db.getCollection('solves').insert(solves(1, 9000));
		expect(await save(db)).toBeFalsy();
		expect(await reread()).toEqual([...solves(150), ...solves(1, 9000)].map((s) => s.id).sort());
	});

	it('forgets the connection when the browser reports it closed', async () => {
		const {adapter} = await launch();
		(adapter as any).idb.onclose();
		expect((adapter as any).idb).toBeNull();
	});

	it('a finished transaction can be aborted again without throwing', async () => {
		const {adapter} = await launch();
		const tx = (adapter as any).idb.transaction(['LokiIncrementalData'], 'readwrite');
		const reported = jest.fn();
		await new Promise<void>((resolve) => {
			tx.oncomplete = () => resolve();
			tx.objectStore('LokiIncrementalData').get('loki');
		});
		tx.onabort = reported;
		expect(() => tx.abort()).not.toThrow();
		expect(reported).toHaveBeenCalledTimes(1);
	});
});
