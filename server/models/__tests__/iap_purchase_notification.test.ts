import {getPrisma} from '../../database';
import {logger} from '../../services/logger';
import {sendPushToUser} from '../../services/push';
import {applyIapPurchase, IapPushKind} from '../iap';

jest.mock('../../database');
jest.mock('../../services/logger', () => ({
	logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));
jest.mock('../../services/push', () => ({sendPushToUser: jest.fn()}));
jest.mock('../../services/admin_notification', () => ({notifyAdminsOfProPurchase: jest.fn()}));
jest.mock('../../services/redis', () => ({RedisNamespace: {}}));
jest.mock('../user_account', () => ({
	getUserByIdWithSettings: jest.fn().mockResolvedValue({id: 'buyer', is_pro: false, settings: {locale: 'tr'}}),
}));

const create = jest.fn().mockResolvedValue({});

function buy(pushKind: IapPushKind) {
	return applyIapPurchase(
		{
			userId: 'buyer',
			platform: 'ios',
			productId: 'pro_monthly',
			originalTxId: 'tx1',
			expiresAt: new Date('2027-01-22T12:00:00Z'),
			eventAt: new Date('2026-12-22T12:00:00Z'),
		} as any,
		pushKind
	);
}

beforeEach(() => {
	jest.clearAllMocks();
	(getPrisma as jest.Mock).mockReturnValue({userAccount: {update: jest.fn()}, notification: {create}});
});

describe('the notification a store purchase sends to its buyer', () => {
	it('is saved and pushed for a first purchase', async () => {
		await buy('initial');
		expect(logger.error).not.toHaveBeenCalled();
		expect(create.mock.calls[0][0].data).toMatchObject({user_id: 'buyer', triggering_user_id: 'buyer'});
		expect(sendPushToUser).toHaveBeenCalledTimes(1);
	});

	it('is not sent for a renewal', async () => {
		await buy('silent');
		expect(create).not.toHaveBeenCalled();
		expect(sendPushToUser).not.toHaveBeenCalled();
	});
});
