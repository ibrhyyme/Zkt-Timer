import 'reflect-metadata';

// Basic restore is scoped to the device asking (server/util/device_scope.ts, owner 2026-12-17).
// The rules that must never break: untagged solves reach every device, a missing or bad tag never
// fails a save, nothing is deleted by a move, and a move is allowed once per 30 days.

jest.mock('../../models/solve', () => ({
	createSolve: jest.fn(async (_user: any, input: any) => ({ ...input })),
	bulkCreateSolves: jest.fn(),
	updateSolve: jest.fn(),
}));
jest.mock('../../models/solve_method_step', () => ({
	createSolveMethodSteps: jest.fn(),
	replaceSolveMethodSteps: jest.fn(),
}));
jest.mock('../../models/user_account', () => ({ updateUserAccountWithParams: jest.fn() }));
jest.mock('../../services/logger', () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }));
jest.mock('../../models/deleted_record', () => ({
	findTombstoned: jest.fn(async () => new Set()),
	isTombstoned: jest.fn(async () => false),
	listDeletedSince: jest.fn(),
	tombstoneWrites: jest.fn(() => []),
}));
jest.mock('../../util/solve_links', () => ({ resolveOwnedLinks: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { SolveResolver } = require('../Solve.resolver');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { createSolve, bulkCreateSolves } = require('../../models/solve');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { cleanDeviceId, nextDeviceMoveAt, DEVICE_MOVE_INTERVAL_DAYS } = require('../../util/device_scope');

const DEVICE = 'device-aaaa-1111';
const DAY = 24 * 60 * 60 * 1000;

const basic = { id: 'user-me', is_pro: false, is_premium: false };
const pro = { id: 'user-me', is_pro: true };

function restoreWhere(user: any, deviceId?: string) {
	const findMany = jest.fn(async (_args: any): Promise<any[]> => []);
	const context = { user, prisma: { solve: { findMany } } } as any;
	return new SolveResolver().recoverMySolves(context, 100, 0, deviceId).then(() => findMany.mock.calls[0][0].where);
}

describe('device-scoped restore', () => {
	const env = process.env.PRO_ENABLED;
	beforeEach(() => {
		process.env.PRO_ENABLED = 'true';
	});
	afterAll(() => {
		process.env.PRO_ENABLED = env;
	});

	it('Basic gets this device and every untagged solve', async () => {
		expect(await restoreWhere(basic, DEVICE)).toEqual({
			user_id: 'user-me',
			OR: [{ device_id: DEVICE }, { device_id: null }],
		});
	});

	it('Basic on an app that sends no device id gets the untagged solves (all it ever wrote)', async () => {
		expect(await restoreWhere(basic, undefined)).toEqual({ user_id: 'user-me', device_id: null });
	});

	it('a malformed device id is treated as none, never as a match for everything', async () => {
		expect(await restoreWhere(basic, 'x')).toEqual({ user_id: 'user-me', device_id: null });
	});

	it('Pro gets everything', async () => {
		expect(await restoreWhere(pro, DEVICE)).toEqual({ user_id: 'user-me' });
	});

	it('a lapsed Pro is Basic again', async () => {
		const lapsed = { id: 'user-me', is_pro: true, pro_expires_at: new Date(Date.now() - DAY) };
		expect((await restoreWhere(lapsed, DEVICE)).OR).toBeDefined();
	});

	it('with Pro switched off everyone gets everything', async () => {
		process.env.PRO_ENABLED = 'false';
		expect(await restoreWhere(basic, DEVICE)).toEqual({ user_id: 'user-me' });
	});
});

describe('device tag on create', () => {
	beforeEach(() => jest.clearAllMocks());

	it('keeps a valid tag', async () => {
		const context = { user: basic, prisma: {} } as any;
		await new SolveResolver().createSolve(context, { id: 's1', time: 10, device_id: DEVICE, from_timer: true });
		expect(createSolve.mock.calls[0][1].device_id).toBe(DEVICE);
	});

	it('stores a bad tag as null and still saves the solve', async () => {
		const context = { user: basic, prisma: {} } as any;
		const saved = await new SolveResolver().createSolve(context, {
			id: 's2',
			time: 10,
			device_id: 'bad id with spaces',
			from_timer: true,
		});
		expect(createSolve).toHaveBeenCalledTimes(1);
		expect(saved.device_id).toBeNull();
	});

	it('bulk: cleans each row, refuses none for it', async () => {
		const context = {
			user: basic,
			prisma: {
				session: { findMany: jest.fn(async () => []) },
				solve: { findMany: jest.fn(async () => []) },
			},
		} as any;
		await new SolveResolver().bulkCreateSolves(context, [
			{ id: 'a', time: 10, device_id: DEVICE, from_timer: true },
			{ id: 'b', time: 11, device_id: '', from_timer: true },
			{ id: 'c', time: 12, from_timer: true },
		]);
		const rows = bulkCreateSolves.mock.calls[0][1];
		expect(rows.map((r: any) => r.device_id)).toEqual([DEVICE, null, null]);
	});
});

describe('cleanDeviceId', () => {
	it('accepts ids the client makes, rejects the rest', () => {
		expect(cleanDeviceId('0b6f4c1e-6c1a-4b7e-9a51-1c2d3e4f5a6b')).toBe('0b6f4c1e-6c1a-4b7e-9a51-1c2d3e4f5a6b');
		expect(cleanDeviceId('short')).toBeNull();
		expect(cleanDeviceId('a'.repeat(65))).toBeNull();
		expect(cleanDeviceId("x' OR 1=1 --")).toBeNull();
		expect(cleanDeviceId(42)).toBeNull();
		expect(cleanDeviceId(null)).toBeNull();
	});
});

/** A stand-in database holding one account's solves and its last move. */
function moveDb(solves: { id: string; device_id: string | null }[], lastMoveAt: Date | null) {
	const account = { last_device_move_at: lastMoveAt };
	const matches = (s: any, where: any) =>
		s.device_id !== null && where.AND.every((c: any) => s.device_id !== c.device_id.not);
	const tx = {
		solve: {
			count: jest.fn(async ({ where }: any) => solves.filter((s) => matches(s, where)).length),
			updateMany: jest.fn(async ({ where, data }: any) => {
				let count = 0;
				for (const s of solves) {
					if (matches(s, where)) {
						s.device_id = data.device_id;
						count++;
					}
				}
				return { count };
			}),
			deleteMany: jest.fn(),
		},
		userAccount: {
			updateMany: jest.fn(async ({ where, data }: any) => {
				const last = account.last_device_move_at;
				const free = !last || last <= where.OR[1].last_device_move_at.lte;
				if (!free) return { count: 0 };
				account.last_device_move_at = data.last_device_move_at;
				return { count: 1 };
			}),
			findUnique: jest.fn(async () => ({ ...account })),
		},
	};
	const prisma = { ...tx, $transaction: async (fn: any) => fn(tx) };
	return { prisma, solves, account, tx };
}

describe('moveSolvesToThisDevice', () => {
	const move = (db: any, deviceId = DEVICE) =>
		new SolveResolver().moveSolvesToThisDevice({ user: basic, prisma: db.prisma } as any, deviceId);

	it('retags the other devices’ solves, leaves untagged ones and deletes nothing', async () => {
		const db = moveDb(
			[
				{ id: '1', device_id: 'phone-old-device-1' },
				{ id: '2', device_id: 'laptop-device-2222' },
				{ id: '3', device_id: null },
				{ id: '4', device_id: DEVICE },
			],
			null
		);
		const result = await move(db);
		expect(result.ok).toBe(true);
		expect(result.moved).toBe(2);
		expect(db.solves.map((s: any) => s.device_id)).toEqual([DEVICE, DEVICE, null, DEVICE]);
		expect(db.solves).toHaveLength(4);
		expect(db.tx.solve.deleteMany).not.toHaveBeenCalled();
		expect(result.next_move_at.getTime() - Date.now()).toBeGreaterThan((DEVICE_MOVE_INTERVAL_DAYS - 1) * DAY);
	});

	it('a second move inside the interval is refused and moves nothing', async () => {
		const db = moveDb([{ id: '1', device_id: 'phone-old-device-1' }], new Date(Date.now() - 5 * DAY));
		const result = await move(db);
		expect(result).toMatchObject({ ok: false, moved: 0 });
		expect(result.next_move_at).toBeInstanceOf(Date);
		expect(db.solves[0].device_id).toBe('phone-old-device-1');
	});

	it('is allowed again once the interval has passed', async () => {
		const db = moveDb(
			[{ id: '1', device_id: 'phone-old-device-1' }],
			new Date(Date.now() - (DEVICE_MOVE_INTERVAL_DAYS + 1) * DAY)
		);
		expect((await move(db)).moved).toBe(1);
	});

	it('nothing to move does not use up the interval', async () => {
		const db = moveDb([{ id: '1', device_id: null }], null);
		expect(await move(db)).toMatchObject({ ok: true, moved: 0, next_move_at: null });
		expect(db.account.last_device_move_at).toBeNull();
	});

	it('refuses a bad device id instead of untagging everything', async () => {
		const db = moveDb([{ id: '1', device_id: 'phone-old-device-1' }], null);
		await expect(move(db, 'bad')).rejects.toThrow();
		expect(db.solves[0].device_id).toBe('phone-old-device-1');
	});
});

describe('nextDeviceMoveAt', () => {
	it('is null when no move was made or the interval passed', () => {
		const now = new Date('2026-12-17T00:00:00Z');
		expect(nextDeviceMoveAt(null, now)).toBeNull();
		expect(nextDeviceMoveAt(new Date('2026-11-01T00:00:00Z'), now)).toBeNull();
		expect(nextDeviceMoveAt(new Date('2026-12-10T00:00:00Z'), now)?.toISOString()).toBe('2027-01-09T00:00:00.000Z');
	});
});
