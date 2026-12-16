/**
 * A browser that refuses to open IndexedDB must leave the app running from memory: every adapter
 * call answers its callback, nothing is thrown. Both refusals were live crashes (2026-12-16).
 */
import Loki from 'lokijs';
import SafeLokiAdapter, {StorageRefusedError} from '../loki_adapter';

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
