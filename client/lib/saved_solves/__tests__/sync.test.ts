import 'reflect-metadata';
import { fakeSavedSolveDb } from '../../../../server/__test__/fake_saved_solve_db';

/**
 * Two devices of one member against the real resolver (over an in-memory database): each device
 * is its own copy of store.ts and sync.ts with its own localStorage, solves and connection.
 */

interface Device {
	storage: Map<string, string>;
	online: boolean;
	/** Solves on this device. */
	local: Set<string>;
	/** Deleted on this device (solve-tombstones.ts). */
	deleted: Set<string>;
	requests: string[];
	/** Runs inside the next request, after the server worked and before the answer arrives. */
	beforeAnswer?: () => void | Promise<void>;
	store: typeof import('../store');
	sync: typeof import('../sync');
}

let mockDevice: Device;
let mockMe: { id: string } | null;
let db: ReturnType<typeof fakeSavedSolveDb>;

(global as any).window = {
	addEventListener: () => {},
	localStorage: {
		getItem: (key: string) => mockDevice.storage.get(key) ?? null,
		setItem: (key: string, value: string) => mockDevice.storage.set(key, value),
	},
};

async function mockRequest(document: any, variables: any) {
	const device = mockDevice;
	const operation = document.definitions.find((d: any) => d.kind === 'OperationDefinition').name.value;
	const field = operation[0].toLowerCase() + operation.slice(1);
	device.requests.push(field);
	if (!device.online) throw Object.assign(new Error('Failed to fetch'), { networkError: new TypeError('Failed to fetch') });
	// eslint-disable-next-line @typescript-eslint/no-var-requires
	const { SavedSolveResolver } = require('../../../../server/resolvers/SavedSolve.resolver');
	const resolver: any = new SavedSolveResolver();
	const context = { prisma: db.prisma, user: { id: mockMe.id } };
	const args =
		field === 'saveSolves'
			? [variables.changes.map((c: any) => ({ ...c, set_at: new Date(c.set_at) }))]
			: field === 'setProfileSolves'
				? [variables.ids]
				: [];
	const answer = JSON.parse(JSON.stringify(await resolver[field](context, ...args)));
	const hook = device.beforeAnswer;
	device.beforeAnswer = undefined;
	await hook?.();
	return { data: { [field]: answer } };
}

jest.mock('../../../components/store', () => ({ getStore: () => ({ getState: () => ({ account: { me: mockMe } }) }) }));
jest.mock('../../../components/api', () => ({ gqlMutateTyped: mockRequest, gqlQueryTyped: mockRequest }));
jest.mock('../../../db/solves/query', () => ({ fetchSolve: (id: string) => (mockDevice.local.has(id) ? { id } : null) }));
jest.mock('../../../util/solve-tombstones', () => ({ getSolveTombstones: () => mockDevice.deleted }));
jest.mock('../../../../server/services/logger', () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }));

function newDevice(...local: string[]): Device {
	const device = { storage: new Map(), online: true, local: new Set(local), deleted: new Set(), requests: [] } as unknown as Device;
	openApp(device);
	return device;
}

/** Fresh modules over the same storage: the app closed and opened again. */
function openApp(device: Device): void {
	jest.isolateModules(() => {
		device.store = require('../store');
		device.sync = require('../sync');
	});
}

async function on(device: Device, action: () => unknown): Promise<string[]> {
	mockDevice = device;
	await action();
	await device.sync.pushSavedSolves();
	return device.store.getSavedState().saved;
}

const refresh = (device: Device) => on(device, () => device.sync.refreshSavedSolves({ force: true }));
const saved = (device: Device) => on(device, () => {});
const serverSolve = (id: string, user_id = 'me') => db.solves.push({ id, user_id });

let phone: Device;
let laptop: Device;

beforeEach(() => {
	jest.useFakeTimers({ now: Date.parse('2026-12-28T10:00:00Z'), doNotFake: ['performance'] } as any);
	mockMe = { id: 'me' };
	db = fakeSavedSolveDb();
	['a', 'b', 'c', 'd'].forEach((id) => serverSolve(id));
	phone = newDevice('a', 'b', 'c', 'd');
	laptop = newDevice('a', 'b', 'c', 'd');
});
afterEach(() => jest.useRealTimers());

const later = (ms = 60_000) => jest.setSystemTime(Date.now() + ms);

describe('two devices', () => {
	it('a solve saved on one shows on the other, and so does removing it', async () => {
		await on(phone, () => phone.sync.setSolveSaved('a', true));
		expect(await saved(laptop)).toEqual([]);
		expect(await refresh(laptop)).toEqual(['a']);

		later();
		await on(laptop, () => laptop.sync.setSolveSaved('a', false));
		expect(await refresh(phone)).toEqual([]);
	});

	it('works offline and goes out later, also after the app was closed', async () => {
		phone.online = false;
		expect(await on(phone, () => phone.sync.setSolveSaved('b', true))).toEqual(['b']);
		openApp(phone);
		expect(await saved(phone)).toEqual(['b']);
		expect(await refresh(laptop)).toEqual([]);

		phone.online = true;
		expect(await refresh(phone)).toEqual(['b']);
		expect(await refresh(laptop)).toEqual(['b']);
	});

	it('the later press wins, not the one that arrives last', async () => {
		await on(phone, () => phone.sync.setSolveSaved('a', true));
		await refresh(laptop);

		// The laptop removes it while offline, then the phone saves it again.
		laptop.online = false;
		later();
		await on(laptop, () => laptop.sync.setSolveSaved('a', false));
		later();
		await on(phone, () => phone.sync.setSolveSaved('a', false));
		later();
		await on(phone, () => phone.sync.setSolveSaved('a', true));

		laptop.online = true;
		expect(await refresh(laptop)).toEqual(['a']);
		expect(await refresh(phone)).toEqual(['a']);
	});

	it('an old offline press does not bring back a solve removed since', async () => {
		phone.online = false;
		await on(phone, () => phone.sync.setSolveSaved('a', true));
		later();
		await on(laptop, () => laptop.sync.setSolveSaved('a', true));
		later();
		await on(laptop, () => laptop.sync.setSolveSaved('a', false));

		phone.online = true;
		expect(await refresh(phone)).toEqual([]);
		expect(await refresh(laptop)).toEqual([]);
	});

	it('saving again wins over a removal elsewhere, also on a device whose clock runs behind', async () => {
		await on(phone, () => phone.sync.setSolveSaved('a', true));
		await refresh(laptop);
		later(10 * 60_000);
		await on(laptop, () => laptop.sync.setSolveSaved('a', false));
		expect(await refresh(phone)).toEqual([]);

		later();
		const behind = Date.now() - 8 * 60_000;
		expect(await on(phone, () => phone.store.setSavedLocal('a', true, behind))).toEqual(['a']);
		expect(await refresh(phone)).toEqual(['a']);
		expect(await refresh(laptop)).toEqual(['a']);
	});

	it('knows the time of a removal from the answer to its own press too', async () => {
		phone.online = false;
		await on(phone, () => phone.sync.setSolveSaved('a', true));
		later();
		await on(laptop, () => laptop.sync.setSolveSaved('a', true));
		later();
		await on(laptop, () => laptop.sync.setSolveSaved('a', false));
		phone.online = true;
		expect(await saved(phone)).toEqual([]);

		later();
		expect(await on(phone, () => phone.store.setSavedLocal('a', true, Date.now() - 5 * 60_000))).toEqual(['a']);
	});

	it('lists the newest first', async () => {
		for (const id of ['a', 'b', 'c']) {
			later();
			await on(phone, () => phone.sync.setSolveSaved(id, true));
		}
		expect(await refresh(laptop)).toEqual(['c', 'b', 'a']);
	});
});

describe('solves the server does not have', () => {
	it('keeps a press on a solve still waiting to be uploaded, and sends it once it is', async () => {
		phone.local.add('new');
		expect(await on(phone, () => phone.sync.setSolveSaved('new', true))).toEqual(['new']);
		expect(await refresh(phone)).toEqual(['new']);
		expect(await refresh(laptop)).toEqual([]);

		serverSolve('new');
		await refresh(phone);
		expect(await refresh(laptop)).toEqual(['new']);
	});

	it('tries once more by itself when the press overtook the upload', async () => {
		phone.local.add('new');
		await on(phone, () => phone.sync.setSolveSaved('new', true));
		serverSolve('new');
		jest.advanceTimersByTime(10_000);
		for (let i = 0; i < 100; i += 1) await Promise.resolve();
		expect(db.rows()).toMatchObject([{ solve_id: 'new', saved: true }]);
		expect(jest.getTimerCount()).toBe(0);
	});

	it('drops a press on a solve deleted on another device', async () => {
		phone.online = false;
		await on(phone, () => phone.sync.setSolveSaved('a', true));
		db.solves.splice(0, 1);
		db.deleted.push({ user_id: 'me', kind: 'solve', record_id: 'a' });
		phone.online = true;
		expect(await refresh(phone)).toEqual([]);
		expect(phone.store.pendingChanges()).toEqual([]);
	});

	it('drops a press on a solve that was never uploaded and is gone from this device', async () => {
		phone.local.add('new');
		await on(phone, () => phone.sync.setSolveSaved('new', true));
		phone.local.delete('new');
		await refresh(phone);
		expect(phone.store.pendingChanges()).toEqual([]);
	});
});

describe('presses during a request', () => {
	it('keeps the newer press made while the older one was on its way', async () => {
		phone.beforeAnswer = () => {
			later();
			phone.sync.setSolveSaved('a', false);
		};
		expect(await on(phone, () => phone.sync.setSolveSaved('a', true))).toEqual([]);
		expect(await refresh(laptop)).toEqual([]);
		expect(phone.store.pendingChanges()).toEqual([]);
	});

	it('a list read before a press does not undo it', async () => {
		// The press is sent and answered before the older list arrives.
		phone.beforeAnswer = () => {
			phone.sync.setSolveSaved('b', true);
			return phone.sync.pushSavedSolves();
		};
		expect(await refresh(phone)).toEqual(['b']);
	});

	it('a list read before the server took the press does not undo it', async () => {
		phone.beforeAnswer = () => {
			phone.store.setSavedLocal('b', true);
			// The second read is answered from before the press, which is sent and answered meanwhile.
			phone.beforeAnswer = () => phone.sync.pushSavedSolves();
		};
		expect(await refresh(phone)).toEqual(['b']);
	});
});

describe('a solve deleted on this device', () => {
	const profile = () => phone.store.getSavedState().profile;
	function remove(id: string) {
		phone.local.delete(id);
		phone.deleted.add(id);
		phone.store.forgetSolves([id]);
	}
	beforeEach(async () => {
		await on(phone, () => phone.sync.setSolveSaved('a', true));
		await on(phone, () => phone.sync.setSolveSaved('b', true));
		await on(phone, () => phone.sync.chooseProfileSolves(['a', 'b']));
	});

	it('leaves the list and the profile at once, and does not stop a new choice', async () => {
		remove('a');
		expect(await saved(phone)).toEqual(['b']);
		expect(profile()).toEqual(['b']);
		db.solves.splice(0, 1);
		await on(phone, () => phone.sync.chooseProfileSolves(['b']));
		expect(profile()).toEqual(['b']);
	});

	it('does not come back from a list read while its delete is still on the way', async () => {
		remove('a');
		expect(await refresh(phone)).toEqual(['b']);
		phone.beforeAnswer = () => remove('b');
		expect(await refresh(phone)).toEqual([]);
	});

	it('is saved again when a backup brought the solve back', async () => {
		remove('a');
		phone.local.add('a');
		expect((await refresh(phone)).sort()).toEqual(['a', 'b']);
	});
});

describe('whose solve can be saved', () => {
	it('own ones only; one of this device may lack its owner', () => {
		mockDevice = phone;
		const { canSaveSolve } = phone.sync;
		expect(canSaveSolve({ id: 'x', user_id: 'me' }, 'me')).toBe(true);
		expect(canSaveSolve({ id: 'x', user_id: 'other' }, 'me')).toBe(false);
		expect(canSaveSolve({ id: 'a' }, 'me')).toBe(true);
		expect(canSaveSolve({ id: 'x' }, 'me')).toBe(false);
		expect(canSaveSolve({ id: 'a', user_id: 'me' }, undefined)).toBe(false);
	});
});

describe('the profile', () => {
	beforeEach(async () => {
		for (const id of ['a', 'b', 'c', 'd']) await on(phone, () => phone.sync.setSolveSaved(id, true));
	});
	const profile = (device: Device) => device.store.getSavedState().profile;

	it('shows the choice on both devices, in order', async () => {
		await on(phone, () => phone.sync.chooseProfileSolves(['c', 'a']));
		expect(profile(phone)).toEqual(['c', 'a']);
		await refresh(laptop);
		expect(profile(laptop)).toEqual(['c', 'a']);
	});

	it('loses a solve that is no longer saved, at once and on the other device', async () => {
		await on(phone, () => phone.sync.chooseProfileSolves(['c', 'a']));
		await refresh(laptop);
		phone.online = false;
		later();
		await on(phone, () => phone.sync.setSolveSaved('c', false));
		expect(profile(phone)).toEqual(['a']);
		phone.online = true;
		await refresh(phone);
		await refresh(laptop);
		expect(profile(laptop)).toEqual(['a']);
	});

	it('needs the network and changes nothing without it', async () => {
		await on(phone, () => phone.sync.chooseProfileSolves(['a']));
		phone.online = false;
		await expect(on(phone, () => phone.sync.chooseProfileSolves(['b']))).rejects.toThrow();
		expect(profile(phone)).toEqual(['a']);
	});

	it('a list read before the choice does not undo it', async () => {
		phone.beforeAnswer = () => phone.sync.chooseProfileSolves(['b', 'c']);
		await refresh(phone);
		expect(profile(phone)).toEqual(['b', 'c']);
	});

	it('a press made while the choice was on its way stays', async () => {
		serverSolve('e');
		phone.beforeAnswer = () => {
			phone.sync.setSolveSaved('e', true);
			return phone.sync.pushSavedSolves();
		};
		await on(phone, () => phone.sync.chooseProfileSolves(['b']));
		expect(profile(phone)).toEqual(['b']);
		expect(phone.store.getSavedState().saved).toContain('e');
	});

	it('can show a solve saved a moment ago, still pending', async () => {
		phone.online = false;
		later();
		await on(phone, () => phone.sync.setSolveSaved('a', false));
		later();
		await on(phone, () => phone.sync.setSolveSaved('a', true));
		phone.online = true;
		await on(phone, () => phone.sync.chooseProfileSolves(['a']));
		expect(profile(phone)).toEqual(['a']);
	});
});

describe('accounts and tabs', () => {
	it('keeps each account its own list and shows a visitor none', async () => {
		await on(phone, () => phone.sync.setSolveSaved('a', true));
		mockMe = { id: 'other' };
		expect(await refresh(phone)).toEqual([]);
		mockMe = null;
		phone.requests.length = 0;
		expect(await on(phone, () => phone.sync.setSolveSaved('a', true))).toEqual([]);
		expect(await refresh(phone)).toEqual([]);
		expect(phone.requests).toEqual([]);
		mockMe = { id: 'me' };
		expect(await saved(phone)).toEqual(['a']);
	});

	it('a second tab does not write over what the first one saved', async () => {
		phone.online = false;
		const tab = { ...phone } as Device;
		openApp(tab);
		await saved(tab);
		await on(phone, () => phone.sync.setSolveSaved('a', true));
		await on(tab, () => tab.sync.setSolveSaved('b', true));
		openApp(phone);
		expect((await saved(phone)).sort()).toEqual(['a', 'b']);
	});
});

describe('requests', () => {
	it('reads at most every 5 minutes unless asked, and sends nothing when nothing is pending', async () => {
		await refresh(phone);
		await on(phone, () => phone.sync.refreshSavedSolves());
		expect(phone.requests).toEqual(['mySavedSolves']);
		later(5 * 60_000);
		await on(phone, () => phone.sync.refreshSavedSolves());
		expect(phone.requests).toEqual(['mySavedSolves', 'mySavedSolves']);
	});

	it('sends a long offline list in parts of 200', async () => {
		phone.online = false;
		await on(phone, () => {
			for (let i = 0; i < 250; i += 1) {
				serverSolve(`s${i}`);
				phone.store.setSavedLocal(`s${i}`, true);
			}
		});
		phone.requests.length = 0;
		phone.online = true;
		expect(await saved(phone)).toHaveLength(250);
		expect(phone.requests).toEqual(['saveSolves', 'saveSolves']);
	});
});
