/** The device copy: a slow device read never replaces what arrived meanwhile. */

const g = global as any;
const saved = ['window', 'indexedDB'].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const);

let finishRead: (row: any) => void;

beforeAll(() => {
	const set = (k: string, value: any) => Object.defineProperty(g, k, {value, configurable: true, writable: true});
	set('window', {});
	const request = (): any => ({});
	const store = {
		get: () => {
			const r = request();
			finishRead = (row) => {
				r.result = row;
				r.onsuccess();
			};
			return r;
		},
		put: () => {
			const r = request();
			setTimeout(() => r.onsuccess(), 0);
			return r;
		},
	};
	set('indexedDB', {
		open: () => {
			const r = request();
			r.result = {transaction: () => ({objectStore: () => store})};
			setTimeout(() => r.onsuccess(), 0);
			return r;
		},
	});
});
afterAll(() => {
	for (const [k, d] of saved) {
		if (d) Object.defineProperty(g, k, d);
		else delete g[k];
	}
});

it('keeps the copy that arrived while the device was being read', async () => {
	const {loadCached, peekCached, storeCached} = await import('../../competition-cache');
	const reading = loadCached<string>('round:x');
	await new Promise((resolve) => setTimeout(resolve, 5));
	storeCached('round:x', 'new', 'idb');
	finishRead({key: 'round:x', data: 'old', ts: Date.now() - 1000});
	expect((await reading)?.data).toBe('new');
	expect(peekCached<string>('round:x')?.data).toBe('new');
});
