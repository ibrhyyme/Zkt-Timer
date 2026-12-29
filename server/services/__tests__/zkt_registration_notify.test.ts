import axios from 'axios';
import {getPrisma} from '../../database';
import {getRedisPubClient} from '../redis';
import {sendPushToUser} from '../push';
import {pickSender} from '../support_auto_reply';
import {runZktRegistrationNotifyTick} from '../cron_zkt_registration_notify';

jest.mock('axios');
jest.mock('../../database');
jest.mock('../logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
jest.mock('../redis', () => ({
	RedisNamespace: {ZKT_FED_REGISTRATIONS: 'reg'},
	createRedisKey: (...parts: string[]) => ({key: parts.join(':')}),
	acquireRedisLock: async () => ({release: async () => {}}),
	getRedisPubClient: jest.fn(),
}));
jest.mock('../push', () => ({sendPushToUser: jest.fn()}));
jest.mock('../support_auto_reply', () => ({pickSender: jest.fn()}));
jest.mock('../../resources/notification_types/zkt_admin_registration', () =>
	jest.fn().mockImplementation(() => ({
		send: jest.fn(),
		notificationType: () => 'zkt_admin_registration',
		link: () => '/x',
	}))
);

const setCursor = jest.fn();

function linked(...ids: string[]) {
	(getPrisma as jest.Mock).mockReturnValue({
		integration: {findMany: jest.fn().mockResolvedValue(ids.map((id) => ({user: {id}})))},
	});
}

beforeEach(() => {
	jest.clearAllMocks();
	process.env.ZKT_INTERNAL_API_SECRET = 's';
	(getRedisPubClient as jest.Mock).mockReturnValue({get: jest.fn().mockResolvedValue('c1'), set: setCursor});
	(pickSender as jest.Mock).mockResolvedValue('sender');
	(axios.get as jest.Mock).mockResolvedValue({
		data: {
			events: [
				{id: 'e1', at: '2026-12-29T10:00:00Z', type: 'registered', competition: {id: 'c', slug: 'c', name: 'Open'}, name: 'Ali'},
			],
			cursor: 'c2',
			more: false,
			recipients: ['z1', 'z2'],
		},
	});
});

afterAll(() => {
	delete process.env.ZKT_INTERNAL_API_SECRET;
});

it('tells every linked admin except the one the automatic messages go out from', async () => {
	linked('sender', 'other');
	await runZktRegistrationNotifyTick();
	expect((sendPushToUser as jest.Mock).mock.calls.map((c) => c[0])).toEqual(['other']);
	expect(setCursor).toHaveBeenCalledWith('reg:cursor', 'c2');
});

it('moves on when nobody is left to tell', async () => {
	linked('sender');
	await runZktRegistrationNotifyTick();
	expect(sendPushToUser).not.toHaveBeenCalled();
	expect(setCursor).toHaveBeenCalledWith('reg:cursor', 'c2');
});
