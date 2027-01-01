/**
 * A browser that refuses to open IndexedDB must leave the app running from memory: every adapter
 * call answers its callback, nothing is thrown. Both refusals were live crashes (2026-12-16).
 */
import Loki from 'lokijs';
import SafeLokiAdapter, {readLegacyDatabase, StorageRefusedError} from '../loki_adapter';

const refusals: Record<string, () => any> = {
	'open() throws': () => {
		throw new Error('IDBFactory.open() called in an invalid security context');
	},
	'the open request fails': () => {
		const request: any = {error: new Error('Internal error opening backing store')};
		setTimeout(() => request.onerror({target: request, preventDefault() {}}), 0);
		return request;
	},
};

afterEach(() => {
	delete (global as any).indexedDB;
});

describe.each(Object.entries(refusals))('%s', (_name, open) => {
	beforeEach(() => {
		(global as any).indexedDB = {open};
	});

	it('loadDatabase reports a refusal', async () => {
		const db = new Loki('t.db', {adapter: new SafeLokiAdapter(), autosave: false} as any);
		const err = await new Promise((resolve) => db.loadDatabase(undefined, resolve));
		expect(err).toBeInstanceOf(StorageRefusedError);
		// Still a working in-memory database.
		expect(db.addCollection('solves').insert({id: 'a'})).toBeTruthy();
	});

	it('saveDatabase, deleteDatabase and getDatabaseList answer too', async () => {
		const adapter = new SafeLokiAdapter();
		expect(await new Promise((r) => adapter.saveDatabase('t.db', '{}', r))).toBeInstanceOf(StorageRefusedError);
		expect(await new Promise((r) => adapter.deleteDatabase('t.db', r))).toBeInstanceOf(StorageRefusedError);
		expect(await new Promise((r) => adapter.getDatabaseList(r))).toEqual([]);
	});
});

/** The browser ends the first visit's upgrade transaction itself (Safari 15, crash group 2026-12-31). */
describe('a first visit whose upgrade transaction is already over', () => {
	it('answers "nothing saved" and throws nothing', async () => {
		const thrown: unknown[] = [];
		(global as any).indexedDB = {
			open: () => {
				const request: any = {
					transaction: {
						abort() {
							throw new Error('The transaction is inactive or finished.');
						},
					},
				};
				setTimeout(() => {
					try {
						request.onupgradeneeded();
					} catch (e) {
						thrown.push(e);
					}
				}, 0);
				return request;
			},
		};
		const answer = await Promise.race([
			new Promise((resolve) => readLegacyDatabase('t.db', resolve)),
			new Promise((resolve) => setTimeout(() => resolve('no answer'), 200)),
		]);
		expect(thrown).toEqual([]);
		expect(answer).toBeNull();
	});
});

/** The database opens, then every read fails: iOS WebKit losing its IndexedDB connection. */
describe('a read that fails on an open database', () => {
	beforeEach(() => {
		const failing = () => {
			const request: any = {error: new Error('Connection to Indexed Database server lost')};
			setTimeout(() => request.onerror({target: request, preventDefault() {}}), 0);
			return request;
		};
		const index = {get: failing, openCursor: failing};
		const db = {close() {}, transaction: () => ({objectStore: () => ({index: () => index})})};
		(global as any).indexedDB = {
			open: () => {
				const request: any = {result: db};
				setTimeout(() => request.onsuccess({target: request}), 0);
				return request;
			},
		};
		(global as any).IDBKeyRange = {only: (v: unknown) => v};
	});

	afterEach(() => {
		delete (global as any).IDBKeyRange;
	});

	it('loadDatabase reports it instead of loading an empty database', async () => {
		const db = new Loki('t.db', {adapter: new SafeLokiAdapter(), autosave: false} as any);
		const err = await new Promise((resolve) => db.loadDatabase(undefined, resolve));
		expect(err).toBeInstanceOf(StorageRefusedError);
	});

	it('getDatabaseList answers an empty list (the stock one read null.length)', async () => {
		const adapter = new SafeLokiAdapter();
		expect(await new Promise((r) => adapter.getDatabaseList(r))).toEqual([]);
		// Again with the catalog already open.
		expect(await new Promise((r) => adapter.getDatabaseList(r))).toEqual([]);
	});
});

/**
 * The cursor hands over a row that is null (Opera 141 on Windows, crash group 2026-12-17). The
 * adapter never writes one, so the store is damaged; the list only opens the catalog at boot.
 */
describe('a catalog row that reads back as null', () => {
	beforeEach(() => {
		const rows = [null, {key: 'zkttimer.db'}];
		const index = {
			openCursor: () => {
				const request: any = {};
				let i = 0;
				const step = () =>
					setTimeout(() => {
						const done = i >= rows.length;
						const value = rows[i++];
						request.onsuccess({target: {result: done ? null : {value, continue: step}}});
					}, 0);
				step();
				return request;
			},
		};
		const db = {close() {}, transaction: () => ({objectStore: () => ({index: () => index})})};
		(global as any).indexedDB = {
			open: () => {
				const request: any = {result: db};
				setTimeout(() => request.onsuccess({target: request}), 0);
				return request;
			},
		};
		(global as any).IDBKeyRange = {only: (v: unknown) => v};
	});

	afterEach(() => {
		delete (global as any).IDBKeyRange;
	});

	it('getDatabaseList skips it and lists the rest', async () => {
		const adapter = new SafeLokiAdapter();
		expect(await new Promise((r) => adapter.getDatabaseList(r))).toEqual(['zkttimer.db']);
		expect(await new Promise((r) => adapter.getDatabaseList(r))).toEqual(['zkttimer.db']);
	});
});
