// Phone pairing relay: only an admin gets a QR token, a token opens one phone once, and
// signals reach only the paired socket.

const store = new Map<string, string>();
const getUser = jest.fn();
const emitted: { room: string; event: string; data?: any }[] = [];

jest.mock('../../services/socket_util', () => ({ getUserFromClient: (...a: any[]) => getUser(...a) }));
jest.mock('../../services/socket', () => ({
	getSocketIO: () => ({ to: (room: string) => ({ emit: (event: string, data?: any) => emitted.push({ room, event, data }) }) }),
}));
const limited = new Set<string>();
const asked: string[] = [];
jest.mock('../../services/rate_limit', () => ({
	checkRateLimit: async (key: string) => (asked.push(key), { allowed: ![...limited].some((l) => key.includes(l)) }),
}));
jest.mock('../../services/redis', () => ({
	RedisNamespace: { CAMERA_LINK_TOKEN: 'cd:camlink:token', CAMERA_LINK_PEER: 'cd:camlink:peer' },
	createRedisKey: (ns: string, hash = '') => ({ key: `${ns}#${hash}` }),
	setKeyInRedis: async ({ key }: { key: string }, value: string) => {
		store.set(key, value);
		return 'OK';
	},
	getValueFromRedis: async ({ key }: { key: string }) => store.get(key) ?? null,
	deleteKeyInRedis: async ({ key }: { key: string }) => (store.delete(key) ? 1 : 0),
	getRedisPubClient: () => ({
		multi: () => {
			let k = '';
			const chain = {
				get: (key: string) => ((k = key), chain),
				del: () => chain,
				exec: async () => {
					const v = store.get(k) ?? null;
					store.delete(k);
					return [
						[null, v],
						[null, v ? 1 : 0],
					];
				},
			};
			return chain;
		},
	}),
}));

import { listenForCameraLinkEvents, validSignal } from '../events';

function fakeSocket(id: string) {
	const handlers: Record<string, (...a: any[]) => any> = {};
	const socket: any = { id, data: {}, connected: true, handshake: { headers: {}, address: '203.0.113.1' }, on: (ev: string, fn: any) => (handlers[ev] = fn) };
	listenForCameraLinkEvents(socket);
	const call = (ev: string, ...args: any[]) => handlers[ev](...args);
	const ask = (ev: string, payload?: any) =>
		new Promise<any>((resolve) => (payload === undefined ? call(ev, resolve) : call(ev, payload, resolve)));
	return { socket, call, ask };
}

beforeEach(() => {
	store.clear();
	emitted.length = 0;
	limited.clear();
	asked.length = 0;
	getUser.mockReset();
});

describe('camera link relay', () => {
	it('gives a token to an admin only', async () => {
		getUser.mockResolvedValue({ id: 'u1', admin: false });
		expect(await fakeSocket('d1').ask('camlink:create')).toEqual({ error: 'forbidden' });
		getUser.mockResolvedValue({ id: 'u2', admin: true });
		const a = await fakeSocket('d2').ask('camlink:create');
		expect(a.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
	});

	it('pairs one phone per token and relays signals to the peer only', async () => {
		getUser.mockResolvedValue({ id: 'u2', admin: true });
		const desk = fakeSocket('desk');
		const { token } = await desk.ask('camlink:create');

		const phone = fakeSocket('phone');
		expect(await phone.ask('camlink:join', { token })).toEqual({ ok: true });
		expect(emitted).toEqual([{ room: 'desk', event: 'camlink:joined', data: undefined }]);
		expect(await fakeSocket('phone2').ask('camlink:join', { token })).toEqual({ error: 'expired' });

		emitted.length = 0;
		await desk.call('camlink:signal', { kind: 'offer', sdp: 'v=0 offer' });
		await phone.call('camlink:signal', { kind: 'answer', sdp: 'v=0 answer', extra: 'dropped' });
		await fakeSocket('stranger').call('camlink:signal', { kind: 'offer', sdp: 'v=0' });
		expect(emitted).toEqual([
			{ room: 'phone', event: 'camlink:signal', data: { kind: 'offer', sdp: 'v=0 offer' } },
			{ room: 'desk', event: 'camlink:signal', data: { kind: 'answer', sdp: 'v=0 answer' } },
		]);
	});

	it('drops the old token when a desktop asks for a new one, and on disconnect', async () => {
		getUser.mockResolvedValue({ id: 'u2', admin: true });
		const desk = fakeSocket('desk');
		const first = await desk.ask('camlink:create');
		const second = await desk.ask('camlink:create');
		expect(await fakeSocket('p1').ask('camlink:join', { token: first.token })).toEqual({ error: 'expired' });
		desk.call('disconnect');
		await new Promise((r) => setTimeout(r, 0));
		expect(await fakeSocket('p2').ask('camlink:join', { token: second.token })).toEqual({ error: 'expired' });
	});

	it('lets only the phone paired last answer the desktop', async () => {
		getUser.mockResolvedValue({ id: 'u2', admin: true });
		const desk = fakeSocket('desk');
		const old = fakeSocket('old');
		await old.ask('camlink:join', { token: (await desk.ask('camlink:create')).token });
		const phone = fakeSocket('phone');
		await phone.ask('camlink:join', { token: (await desk.ask('camlink:create')).token });
		emitted.length = 0;
		await old.call('camlink:signal', { kind: 'answer', sdp: 'v=0 old' });
		expect(emitted).toEqual([]);
		await phone.call('camlink:signal', { kind: 'answer', sdp: 'v=0 new' });
		expect(emitted).toEqual([{ room: 'desk', event: 'camlink:signal', data: { kind: 'answer', sdp: 'v=0 new' } }]);
	});

	it('leaves one live token however many a desktop asks for at once', async () => {
		getUser.mockResolvedValue({ id: 'u2', admin: true });
		const desk = fakeSocket('desk');
		await desk.ask('camlink:create');
		await Promise.all([1, 2, 3, 4].map(() => desk.ask('camlink:create')));
		expect([...store.keys()].filter((k) => k.startsWith('cd:camlink:token'))).toHaveLength(1);
	});

	it('makes no token for a socket that left while the user was looked up', async () => {
		const desk = fakeSocket('desk');
		getUser.mockImplementation(async () => {
			desk.socket.connected = false;
			desk.call('disconnect');
			return { id: 'u2', admin: true };
		});
		await desk.call('camlink:create');
		expect(store.size).toBe(0);
	});

	it('answers a phone that asks again with the token it already used', async () => {
		getUser.mockResolvedValue({ id: 'u2', admin: true });
		const { token } = await fakeSocket('desk').ask('camlink:create');
		const phone = fakeSocket('phone');
		expect(await phone.ask('camlink:join', { token })).toEqual({ ok: true });
		expect(await phone.ask('camlink:join', { token })).toEqual({ ok: true });
		expect(emitted.filter((e) => e.event === 'camlink:joined')).toHaveLength(1);
	});

	it('limits each event per address', async () => {
		getUser.mockResolvedValue({ id: 'u2', admin: true });
		const desk = fakeSocket('desk');
		const phone = fakeSocket('phone');
		await phone.ask('camlink:join', { token: (await desk.ask('camlink:create')).token });
		await desk.call('camlink:signal', { kind: 'offer', sdp: 'v=0' });
		expect(asked).toEqual(['camlink:create:203.0.113.1', 'camlink:join:203.0.113.1', 'camlink:signal:203.0.113.1']);
		getUser.mockClear();
		emitted.length = 0;
		limited.add('camlink');
		expect(await desk.ask('camlink:create')).toEqual({ error: 'limited' });
		expect(getUser).not.toHaveBeenCalled();
		expect(await phone.ask('camlink:join', { token: 'T'.repeat(22) })).toEqual({ error: 'limited' });
		await desk.call('camlink:signal', { kind: 'offer', sdp: 'v=0' });
		expect(emitted).toEqual([]);
	});

	it('refuses malformed tokens and signals', async () => {
		expect(await fakeSocket('p').ask('camlink:join', { token: '../x' })).toEqual({ error: 'expired' });
		expect(await fakeSocket('p').ask('camlink:join', null)).toEqual({ error: 'expired' });
		expect(validSignal({ kind: 'offer', sdp: 'x'.repeat(20001) })).toBe(false);
		expect(validSignal({ kind: 'candidate', sdp: 'x' })).toBe(false);
		expect(validSignal({ kind: 'answer', sdp: 'v=0' })).toBe(true);
	});
});
