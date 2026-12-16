/**
 * iOS drops the IndexedDB connection while the app is in the background. The queue holds
 * solves that have not reached the server, so a dead connection must neither reject into
 * nowhere nor hide what was queued.
 */
jest.mock('../../lib/sync-gate', () => ({canWriteSync: () => true}));
jest.mock('../../components/store', () => ({getStore: () => null}));

const BACKUP_KEY = 'zkt_offline_queue_backup';

export {};

type Mode = 'ok' | 'dead';

/** Just enough IndexedDB for the queue: one store, and a connection that can die. */
function fakeIndexedDb() {
	const rows = new Map<string, any>();
	const state = {mode: 'ok' as Mode, opened: 0};
	const later = (fn: () => void) => setTimeout(fn, 0);

	function connection() {
		state.opened++;
		return {
			objectStoreNames: {contains: () => true},
			close() {},
			transaction() {
				const dead = state.mode === 'dead';
				const tx: any = {error: new Error('connection lost')};
				const request = (run: () => any) => {
					const req: any = {error: tx.error};
					later(() => {
						if (dead) return req.onerror?.();
						req.result = run();
						req.onsuccess?.();
					});
					return req;
				};
				tx.objectStore = () => ({
					add: (row: any) => request(() => void rows.set(row.id, row)),
					put: (row: any) => request(() => void rows.set(row.id, row)),
					delete: (id: string) => request(() => void rows.delete(id)),
					getAll: () => request(() => [...rows.values()]),
					getAllKeys: () => request(() => [...rows.keys()]),
				});
				later(() => later(() => (dead ? tx.onerror?.() : tx.oncomplete?.())));
				return tx;
			},
		};
	}

	const factory = {
		open() {
			const req: any = {};
			later(() => {
				req.result = connection();
				req.onsuccess();
			});
			return req;
		},
	};
	return {factory, rows, state};
}

describe('offline queue on a lost IndexedDB connection', () => {
	let idb: ReturnType<typeof fakeIndexedDb>;
	let queue: typeof import('../offline-queue');
	const storage = new Map<string, string>();

	beforeEach(() => {
		jest.resetModules();
		jest.spyOn(console, 'error').mockImplementation(() => {});
		storage.clear();
		idb = fakeIndexedDb();
		(global as any).indexedDB = idb.factory;
		(global as any).localStorage = {
			getItem: (k: string) => storage.get(k) ?? null,
			setItem: (k: string, v: string) => void storage.set(k, v),
			removeItem: (k: string) => void storage.delete(k),
		};
		queue = require('../offline-queue');
	});

	afterEach(() => {
		jest.restoreAllMocks();
		delete (global as any).indexedDB;
		delete (global as any).localStorage;
	});

	it('answers a failed read from the backup', async () => {
		const id = await queue.addToQueue('createSolve', {input: {id: 's1'}});
		idb.state.mode = 'dead';
		expect((await queue.getAllQueued()).map((m) => m.id)).toEqual([id]);
	});

	it('opens a new connection and keeps what was queued while it was dead', async () => {
		const first = await queue.addToQueue('createSolve', {input: {id: 's1'}});
		idb.state.mode = 'dead';
		const second = await queue.addToQueue('createSolve', {input: {id: 's2'}});
		expect(idb.rows.has(second)).toBe(false);

		idb.state.mode = 'ok';
		const third = await queue.addToQueue('createSolve', {input: {id: 's3'}});
		expect(idb.state.opened).toBeGreaterThan(1);
		expect([...idb.rows.keys()].sort()).toEqual([first, second, third].sort());
		expect(JSON.parse(storage.get(BACKUP_KEY)).length).toBe(3);
	});
});
