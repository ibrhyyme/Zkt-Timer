// Phone pairing relay: only an admin gets a QR token, a token opens one phone once, and
// signals reach only the paired socket.

const store = new Map<string, string>();
const getUser = jest.fn();
const emitted: { room: string; event: string; data?: any }[] = [];

jest.mock('../../services/socket_util', () => ({ getUserFromClient: (...a: any[]) => getUser(...a) }));
jest.mock('../../services/socket', () => ({
	getSocketIO: () => ({ to: (room: string) => ({ emit: (event: string, data?: any) => emitted.push({ room, event, data }) }) }),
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
	const socket: any = { id, data: {}, on: (ev: string, fn: any) => (handlers[ev] = fn) };
	listenForCameraLinkEvents(socket);
	const call = (ev: string, ...args: any[]) => handlers[ev](...args);
	const ask = (ev: string, payload?: any) =>
		new Promise<any>((resolve) => (payload === undefined ? call(ev, resolve) : call(ev, payload, resolve)));
	return { socket, call, ask };
}

beforeEach(() => {
	store.clear();
	emitted.length = 0;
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

	it('refuses malformed tokens and signals', async () => {
		expect(await fakeSocket('p').ask('camlink:join', { token: '../x' })).toEqual({ error: 'expired' });
		expect(await fakeSocket('p').ask('camlink:join', null)).toEqual({ error: 'expired' });
		expect(validSignal({ kind: 'offer', sdp: 'x'.repeat(20001) })).toBe(false);
		expect(validSignal({ kind: 'candidate', sdp: 'x' })).toBe(false);
		expect(validSignal({ kind: 'answer', sdp: 'v=0' })).toBe(true);
	});
});
