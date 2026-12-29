import {getPrisma} from '../../database';
import {askWhyTheyLeft} from '../../services/cancel_question';
import {thankForPro} from '../../services/pro_thanks';
import {revenueCatWebhookHandler} from '../revenuecat_webhook';

jest.mock('../../database');
jest.mock('../../services/logger', () => ({
	logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));
jest.mock('../../services/push', () => ({sendPushToUser: jest.fn()}));
jest.mock('../../services/redis', () => ({
	RedisNamespace: {IAP_EVENTS: 'iap_events'},
	createRedisKey: (...parts: string[]) => parts.join(':'),
	keyExistsInRedis: jest.fn().mockResolvedValue(0),
	setKeyInRedis: jest.fn(),
}));
jest.mock('../../services/admin_notification', () => ({
	notifyAdminsOfProPurchase: jest.fn(),
	notifyAdminsOfProCancellation: jest.fn(),
}));
jest.mock('../../services/cancel_question', () => ({askWhyTheyLeft: jest.fn()}));
jest.mock('../../services/pro_thanks', () => ({
	...jest.requireActual('../../services/pro_thanks'),
	thankForPro: jest.fn(),
}));
jest.mock('../../resources/notification_types/membership_granted', () => jest.fn());
jest.mock('../../i18n_server', () => ({createI18nInstance: jest.fn()}));

let account: any;
const createPayments = jest.fn();
jest.mock('../../models/user_account', () => ({getUserByIdWithSettings: jest.fn(async () => account)}));

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-22T12:00:00Z');
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * DAY);

const MONTHLY = 'zkt_pro_monthly';
const YEARLY = 'zkt_pro_yearly';
const LIFETIME = 'zkt_pro_lifetime';

const fetchMock = jest.fn();

interface Records {
	admin?: any[];
	promo?: any[];
	competition?: any[];
	wca?: any[];
}

/** One member row the handler reads and writes, plus the grants on record. */
function member(over: any = {}, records: Records = {}) {
	account = {
		id: 'u1',
		is_pro: true,
		pro_expires_at: null,
		iap_product_id: null,
		iap_original_tx_id: null,
		iap_cancellation_at: null,
		revenuecat_user_id: 'u1',
		...over,
	};
	(getPrisma as jest.Mock).mockReturnValue({
		userAccount: {
			findUnique: jest.fn(async () => ({...account})),
			update: jest.fn(async ({data}: any) => Object.assign(account, data)),
		},
		storePayment: {createMany: createPayments},
		adminAuditLog: {findMany: jest.fn().mockResolvedValue(records.admin ?? [])},
		promoCodeRedemption: {findMany: jest.fn().mockResolvedValue(records.promo ?? [])},
		competitionProGift: {findMany: jest.fn().mockResolvedValue(records.competition ?? [])},
		wcaProGift: {findMany: jest.fn().mockResolvedValue(records.wca ?? [])},
	});
}

/** What GET /v1/subscribers answers. */
function revenueCatHas(productId: string | null, expires: Date | null = null) {
	fetchMock.mockResolvedValue({
		ok: true,
		json: async () => ({
			subscriber: {
				entitlements: productId
					? {pro: {product_identifier: productId, expires_date: expires && expires.toISOString()}}
					: {},
				subscriptions: productId && expires ? {[productId]: {store: 'app_store'}} : {},
				non_subscriptions: productId && !expires ? {[productId]: [{store: 'app_store'}]} : {},
			},
		}),
	});
}

let eventNo = 0;
async function send(event: any): Promise<number> {
	let status = 0;
	const res: any = {
		status(code: number) {
			status = code;
			return this;
		},
		json: jest.fn(),
	};
	const body = {event: {id: `e${++eventNo}`, app_user_id: 'u1', store: 'APP_STORE', ...event}};
	await revenueCatWebhookHandler({headers: {authorization: 'Bearer hook'}, body} as any, res);
	return status;
}

// Same shape as RevenueCat's sample refund: the end date is pulled back to the refund.
function refund(productId: string, tx: string, purchasedDaysAgo: number, over: any = {}) {
	return {
		type: 'CANCELLATION',
		cancel_reason: 'CUSTOMER_SUPPORT',
		price: -9.99,
		product_id: productId,
		original_transaction_id: tx,
		purchased_at_ms: daysFromNow(-purchasedDaysAgo).getTime(),
		expiration_at_ms: productId.startsWith(LIFETIME) ? null : NOW.getTime() - 60000,
		...over,
	};
}

beforeAll(() => {
	jest.useFakeTimers({now: NOW, doNotFake: ['performance']} as any);
});

beforeEach(() => {
	process.env.REVENUECAT_WEBHOOK_SECRET = 'hook';
	process.env.REVENUECAT_SECRET_KEY = 'rc';
	(global as any).fetch = fetchMock;
	revenueCatHas(null);
});

afterAll(() => {
	jest.useRealTimers();
	delete process.env.REVENUECAT_WEBHOOK_SECRET;
	delete process.env.REVENUECAT_SECRET_KEY;
});

describe('a refund ends the Pro it paid for', () => {
	it('lifetime', async () => {
		member({iap_product_id: LIFETIME, iap_original_tx_id: 't1'});
		expect(await send(refund(LIFETIME, 't1', 5))).toBe(200);
		expect(account).toMatchObject({is_pro: false, pro_expires_at: null, iap_product_id: null, iap_original_tx_id: null});
	});

	it.each([
		[MONTHLY, 20],
		[YEARLY, 355],
		[`${MONTHLY}:monthly-autorenewing`, 20],
	])('%s, though its paid period has days left', async (productId, daysLeft) => {
		member({iap_product_id: productId, iap_original_tx_id: 't1', pro_expires_at: daysFromNow(daysLeft)});
		await send(refund(productId, 't1', 10));
		expect(account).toMatchObject({is_pro: false, pro_expires_at: null, iap_product_id: null});
	});

	it('when the store names another reason but the price is negative', async () => {
		member({iap_product_id: LIFETIME, iap_original_tx_id: 't1'});
		await send(refund(LIFETIME, 't1', 5, {store: 'PLAY_STORE', cancel_reason: 'DEVELOPER_INITIATED'}));
		expect(account.is_pro).toBe(false);
	});

	it('when it arrives as an EXPIRATION', async () => {
		member({iap_product_id: MONTHLY, iap_original_tx_id: 't1', pro_expires_at: daysFromNow(20)});
		await send(refund(MONTHLY, 't1', 10, {type: 'EXPIRATION', cancel_reason: undefined, expiration_reason: 'CUSTOMER_SUPPORT'}));
		expect(account.is_pro).toBe(false);
	});

	it('when a sync left no transaction id and the bare product id', async () => {
		member({iap_product_id: MONTHLY, pro_expires_at: daysFromNow(20)});
		await send(refund(`${MONTHLY}:monthly-autorenewing`, 't1', 10));
		expect(account.is_pro).toBe(false);
	});

	it('and is not undone by a REST answer that still lists the refunded product', async () => {
		revenueCatHas(LIFETIME);
		member({iap_product_id: LIFETIME, iap_original_tx_id: 't1'});
		await send(refund(LIFETIME, 't1', 5));
		expect(account.is_pro).toBe(false);
	});
});

describe('a plain cancellation', () => {
	it.each(['UNSUBSCRIBE', 'BILLING_ERROR'])('%s keeps Pro until the period ends', async (cancel_reason) => {
		const until = daysFromNow(20);
		member({iap_product_id: MONTHLY, iap_original_tx_id: 't1', pro_expires_at: until});
		await send(refund(MONTHLY, 't1', 10, {cancel_reason, price: 0, expiration_at_ms: until.getTime()}));
		expect(account).toMatchObject({is_pro: true, pro_expires_at: until, iap_product_id: MONTHLY});
		expect(account.iap_cancellation_at).toEqual(daysFromNow(-10));
	});
});

describe('Pro given outside the stores survives a refund', () => {
	const bought = (productId: string, over: any = {}) => ({iap_product_id: productId, iap_original_tx_id: 't1', ...over});
	const adminGrant = (at: Date, expires_at: Date | null) => ({
		action: 'pro_grant',
		created_at: at,
		details: JSON.stringify({minutes: 1, expires_at}),
	});
	const promo = (at: Date, days: number, membership_type = 'pro') => ({
		redeemed_at: at,
		promo_code: {membership_type, duration_minutes: days < 0 ? -1 : days * 1440},
	});

	it('a date past the paid period, with no record of who gave it', async () => {
		const until = daysFromNow(90);
		member(bought(MONTHLY, {pro_expires_at: until}));
		await send(refund(MONTHLY, 't1', 10));
		expect(account).toMatchObject({is_pro: true, pro_expires_at: until, iap_product_id: null});
	});

	it('an endless admin Pro under a subscription', async () => {
		member(bought(MONTHLY));
		await send(refund(MONTHLY, 't1', 10));
		expect(account).toMatchObject({is_pro: true, pro_expires_at: null, iap_product_id: null});
	});

	it.each<[string, Records]>([
		['admin', {admin: [adminGrant(daysFromNow(-20), daysFromNow(40))]}],
		['promo code', {promo: [promo(daysFromNow(-20), 60)]}],
		['competition gift', {competition: [{granted_at: daysFromNow(-20), pro_until: daysFromNow(40)}]}],
		['WCA gift', {wca: [{granted_at: daysFromNow(-20), pro_until: daysFromNow(40)}]}],
	])('%s days hidden under a longer purchase', async (_name, records) => {
		member(bought(YEARLY, {pro_expires_at: daysFromNow(355)}), records);
		await send(refund(YEARLY, 't1', 10));
		expect(account).toMatchObject({is_pro: true, pro_expires_at: daysFromNow(40)});

		member(bought(LIFETIME), records);
		await send(refund(LIFETIME, 't1', 10));
		expect(account).toMatchObject({is_pro: true, pro_expires_at: daysFromNow(40)});
	});

	it('an endless admin grant or code under lifetime', async () => {
		member(bought(LIFETIME), {admin: [adminGrant(daysFromNow(-20), null)]});
		await send(refund(LIFETIME, 't1', 10));
		expect(account).toMatchObject({is_pro: true, pro_expires_at: null});

		member(bought(LIFETIME), {promo: [promo(daysFromNow(-20), -1)]});
		await send(refund(LIFETIME, 't1', 10));
		expect(account).toMatchObject({is_pro: true, pro_expires_at: null});
	});

	it('but not days already used up, taken back by an admin or swapped for Premium', async () => {
		const ended: Records[] = [
			{promo: [promo(daysFromNow(-60), 30)]},
			{
				promo: [promo(daysFromNow(-60), 365)],
				admin: [{action: 'pro_revoke', created_at: daysFromNow(-30), details: null}],
			},
			{promo: [promo(daysFromNow(-60), 365), promo(daysFromNow(-30), 10, 'premium')]},
		];
		for (const records of ended) {
			member(bought(LIFETIME), records);
			await send(refund(LIFETIME, 't1', 10));
			expect(account.is_pro).toBe(false);
		}
	});
});

describe('an event about another purchase', () => {
	const lifetimeOwner = {iap_product_id: LIFETIME, iap_original_tx_id: 't2'};

	it.each([
		['refund', refund(MONTHLY, 't1', 10)],
		['end', refund(MONTHLY, 't1', 30, {type: 'EXPIRATION', cancel_reason: undefined, expiration_reason: 'UNSUBSCRIBE', price: 0})],
	])('the %s of the old monthly leaves lifetime alone', async (_name, event) => {
		member(lifetimeOwner);
		await send(event);
		expect(account).toMatchObject({is_pro: true, pro_expires_at: null, ...lifetimeOwner});
	});

	it('the end of a monthly that renewed after the lifetime purchase leaves Pro endless', async () => {
		member({iap_product_id: MONTHLY, iap_original_tx_id: 't1'});
		await send(refund(MONTHLY, 't1', 30, {type: 'EXPIRATION', cancel_reason: undefined, expiration_reason: 'UNSUBSCRIBE', price: 0}));
		expect(account).toMatchObject({is_pro: true, pro_expires_at: null});

		// and a later refund of that lifetime still finds it
		await send(refund(LIFETIME, 't2', 40));
		expect(account.is_pro).toBe(false);
	});

	it('refunding lifetime falls back to the subscription still being paid', async () => {
		const until = daysFromNow(12);
		revenueCatHas(MONTHLY, until);
		member(lifetimeOwner);
		await send(refund(LIFETIME, 't2', 5));
		expect(account).toMatchObject({is_pro: true, pro_expires_at: until, iap_product_id: MONTHLY});
	});
});

describe('expiration and reversed refunds', () => {
	it('an ended subscription loses Pro, longer admin days stay', async () => {
		const ended = refund(MONTHLY, 't1', 30, {type: 'EXPIRATION', cancel_reason: undefined, expiration_reason: 'UNSUBSCRIBE', price: 0});
		member({iap_product_id: MONTHLY, iap_original_tx_id: 't1', pro_expires_at: daysFromNow(-0.01)});
		await send(ended);
		expect(account).toMatchObject({is_pro: false, pro_expires_at: null});

		member({iap_product_id: MONTHLY, iap_original_tx_id: 't1', pro_expires_at: daysFromNow(1)});
		await send(ended);
		expect(account).toMatchObject({is_pro: true, pro_expires_at: daysFromNow(1)});
	});

	it('a reversed refund gives Pro back', async () => {
		revenueCatHas(LIFETIME);
		member({is_pro: false});
		expect(await send({type: 'REFUND_REVERSED', product_id: LIFETIME, original_transaction_id: 't1'})).toBe(200);
		expect(account).toMatchObject({is_pro: true, pro_expires_at: null, iap_product_id: LIFETIME});
	});

	it('asks RevenueCat to retry when the reversed refund could not be checked', async () => {
		fetchMock.mockResolvedValue({ok: false, status: 503});
		member({is_pro: false});
		expect(await send({type: 'REFUND_REVERSED', product_id: LIFETIME})).toBe(500);
	});
});

describe('store payments', () => {
	const renewal = {
		type: 'RENEWAL',
		environment: 'PRODUCTION',
		product_id: MONTHLY,
		original_transaction_id: 't1',
		price: 1.94,
		price_in_purchased_currency: 99.99,
		currency: 'TRY',
		tax_percentage: 0.2,
		commission_percentage: 0.1,
		purchased_at_ms: NOW.getTime(),
		expiration_at_ms: daysFromNow(31).getTime(),
	};

	beforeEach(() => createPayments.mockReset());

	it('keeps what a renewal brought in, once per event', async () => {
		member({iap_product_id: MONTHLY, iap_original_tx_id: 't1', pro_expires_at: NOW});
		await send({...renewal, id: 'evt'});
		expect(createPayments).toHaveBeenCalledWith({
			data: [expect.objectContaining({event_id: 'evt', user_id: 'u1', kind: 'payment', plan: 'monthly', gross_local: 99.99})],
			skipDuplicates: true,
		});
	});

	it('still gives Pro when the payment cannot be written', async () => {
		createPayments.mockRejectedValue(new Error('db'));
		member({is_pro: false});
		expect(await send(renewal)).toBe(200);
		expect(account).toMatchObject({is_pro: true, iap_product_id: MONTHLY});
	});

	it('writes nothing for a member who only switches the renewal off', async () => {
		member({iap_product_id: MONTHLY, iap_original_tx_id: 't1'});
		await send({...renewal, type: 'CANCELLATION', cancel_reason: 'UNSUBSCRIBE', price: 0});
		expect(createPayments).not.toHaveBeenCalled();
	});
});

describe('asking why they left', () => {
	const cancel = {
		type: 'CANCELLATION',
		cancel_reason: 'UNSUBSCRIBE',
		environment: 'PRODUCTION',
		price: 0,
		product_id: MONTHLY,
		original_transaction_id: 't1',
	};

	beforeEach(() => {
		(askWhyTheyLeft as jest.Mock).mockClear();
		member({iap_product_id: MONTHLY, iap_original_tx_id: 't1', pro_expires_at: daysFromNow(10)});
	});

	it('asks a member who switched the renewal off', async () => {
		expect(await send(cancel)).toBe(200);
		expect(askWhyTheyLeft).toHaveBeenCalledWith('u1');
	});

	it.each([
		['a declined card', {cancel_reason: 'BILLING_ERROR'}],
		['a refund', {cancel_reason: 'CUSTOMER_SUPPORT', price: -2}],
		['a refund sent as an unsubscribe', {price: -2}],
		['a sandbox purchase', {environment: 'SANDBOX'}],
	])('does not ask after %s', async (_, over) => {
		await send({...cancel, ...over});
		expect(askWhyTheyLeft).not.toHaveBeenCalled();
	});
});

describe('thanking for a purchase', () => {
	const buy = (over: any = {}) => ({
		type: 'INITIAL_PURCHASE',
		environment: 'PRODUCTION',
		product_id: MONTHLY,
		original_transaction_id: 't1',
		purchased_at_ms: NOW.getTime(),
		expiration_at_ms: daysFromNow(30).getTime(),
		...over,
	});

	beforeEach(() => {
		(thankForPro as jest.Mock).mockClear();
	});

	it.each([
		['a first subscription', {}, {is_pro: false}],
		['a trial', {period_type: 'TRIAL'}, {is_pro: false}],
		['a purchase the app has already synced', {}, {iap_product_id: MONTHLY, pro_expires_at: daysFromNow(30)}],
		['lifetime', {type: 'NON_RENEWING_PURCHASE', product_id: LIFETIME, expiration_at_ms: null}, {is_pro: false}],
	])('thanks for %s', async (_, event, row) => {
		member(row);
		expect(await send(buy(event))).toBe(200);
		expect(thankForPro).toHaveBeenCalledWith('u1');
	});

	it.each([
		['a renewal', {type: 'RENEWAL'}, {iap_product_id: MONTHLY}],
		['a plan change', {type: 'PRODUCT_CHANGE', product_id: YEARLY}, {iap_product_id: MONTHLY}],
		['a plan change on Google Play', {store: 'PLAY_STORE', product_id: `${YEARLY}:yearly`}, {iap_product_id: `${MONTHLY}:monthly`}],
		['a sandbox purchase', {environment: 'SANDBOX'}, {is_pro: false}],
		['a sandbox lifetime', {type: 'NON_RENEWING_PURCHASE', product_id: LIFETIME, environment: 'SANDBOX'}, {is_pro: false}],
		['a promotional grant', {store: 'PROMOTIONAL'}, {is_pro: false}],
	])('says nothing for %s', async (_, event, row) => {
		member(row);
		expect(await send(buy(event))).toBe(200);
		expect(thankForPro).not.toHaveBeenCalled();
	});
});
