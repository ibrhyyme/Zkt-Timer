import {getPrisma} from '../../database';
import {getSiteConfig} from '../../models/site_config';
import {insertMessage, isBlockedBetween, openAdminConversation} from '../../models/messaging';
import {deliverMessage} from '../dm_delivery';
import {createI18nInstance} from '../../i18n_server';
import {isPlanChange, thankForPro} from '../pro_thanks';

jest.mock('../../database');
jest.mock('../../models/site_config', () => ({getSiteConfig: jest.fn()}));
jest.mock('../../models/messaging', () => ({
	insertMessage: jest.fn(),
	isBlockedBetween: jest.fn(),
	openAdminConversation: jest.fn(),
}));
jest.mock('../dm_delivery', () => ({deliverMessage: jest.fn()}));
jest.mock('../logger', () => ({
	logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

const insert = insertMessage as jest.Mock;
let member: any;

function buyer(over: any = {}) {
	member = {pro_thanked_at: null, cancel_asked_at: null, settings: {locale: 'tr'}, ...over};
	(getPrisma as jest.Mock).mockReturnValue({
		userAccount: {
			findFirst: jest.fn(async () => ({id: 'admin1'})),
			findUnique: jest.fn(async ({where}) => (where.id === 'admin1' ? {username: 'admin', admin: true} : member)),
			updateMany: jest.fn(async ({data}) => {
				if (member.pro_thanked_at) return {count: 0};
				Object.assign(member, data);
				return {count: 1};
			}),
			update: jest.fn(async ({data}) => Object.assign(member, data)),
		},
		conversationParticipant: {updateMany: jest.fn()},
	});
}

beforeEach(() => {
	jest.clearAllMocks();
	(getSiteConfig as jest.Mock).mockResolvedValue({messaging_enabled: true, welcome_sender_id: null});
	(isBlockedBetween as jest.Mock).mockResolvedValue(false);
	(openAdminConversation as jest.Mock).mockResolvedValue('conv1');
	insert.mockImplementation(async (p) => ({id: 'm1', ...p}));
});

describe('thankForPro', () => {
	it('thanks a member once for life, in Turkey too, without using up the cancel question', async () => {
		buyer();
		expect(await thankForPro('u1')).toBe(true);
		expect(await thankForPro('u1')).toBe(false);
		expect(insert).toHaveBeenCalledTimes(1);
		expect(insert.mock.calls[0][0]).toMatchObject({
			senderId: 'admin1',
			body: createI18nInstance('tr').t('pro_thanks.body'),
		});
		expect(insert.mock.calls[0][0].body).toContain('zktimer.app/pro');
		expect(member.cancel_asked_at).toBeNull();
		expect(deliverMessage).toHaveBeenCalledTimes(1);
	});

	it('stays silent when messaging is off or either side blocked the other', async () => {
		buyer();
		(getSiteConfig as jest.Mock).mockResolvedValueOnce({messaging_enabled: false, welcome_sender_id: null});
		expect(await thankForPro('u1')).toBe(false);
		(isBlockedBetween as jest.Mock).mockResolvedValueOnce(true);
		expect(await thankForPro('u1')).toBe(false);
		expect(insert).not.toHaveBeenCalled();
		expect(member.pro_thanked_at).toBeNull();
	});

	it('swallows a failure and leaves the member able to get it later', async () => {
		buyer();
		insert.mockRejectedValueOnce(new Error('db'));
		expect(await thankForPro('u1')).toBe(false);
		expect(member.pro_thanked_at).toBeNull();
	});
});

it.each([
	[null, 'zkt_pro_monthly', false],
	['zkt_pro_monthly', 'zkt_pro_monthly:monthly', false],
	['zkt_pro_monthly:monthly', 'zkt_pro_yearly:yearly', true],
])('holding %s and buying %s: plan change %s', (held, bought, change) => {
	expect(isPlanChange(held, bought)).toBe(change);
});
