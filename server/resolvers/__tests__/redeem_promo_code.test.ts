import 'reflect-metadata';

// redeemPromoCode: a hall full of people behind one IP can all redeem, guessing stays as
// hard as before, and one use never reaches two people.

let codes: any[];
let redemptions: any[];
let accounts: Record<string, any>;
let counters: Record<string, number>;

const tx: any = {
	promoCode: {
		updateMany: jest.fn(async ({where}: any) => {
			const c = codes.find((x) => x.id === where.id && x.is_active && x.current_uses < where.current_uses.lt);
			if (c) c.current_uses++;
			return {count: c ? 1 : 0};
		}),
	},
	userAccount: {update: jest.fn(async ({where, data}: any) => Object.assign(accounts[where.id], data))},
};
const prisma: any = {
	promoCode: {findMany: async ({where}: any) => codes.filter((c) => where.code.in.includes(c.code)).map((c) => ({...c}))},
	promoCodeRedemption: {
		findFirst: async ({where}: any) =>
			redemptions.find((r) => {
				if (r.user_id !== where.user_id) return false;
				const code = codes.find((c) => c.id === r.promo_code_id);
				return where.OR.some((o: any) =>
					o.promo_code_id
						? o.promo_code_id === r.promo_code_id
						: code.wca_gift_campaign_id === o.promo_code.wca_gift_campaign_id &&
						  code.wca_gift_audience === o.promo_code.wca_gift_audience
				);
			}) ?? null,
	},
	// Takes its own redemption back on a throw, like the real one.
	$transaction: async (fn: any) => {
		let mine: any = null;
		const own = {...tx, promoCodeRedemption: {create: async ({data}: any) => redemptions.push((mine = data))}};
		try {
			return await fn(own);
		} catch (e) {
			redemptions = redemptions.filter((r) => r !== mine);
			throw e;
		}
	},
};
jest.mock('../../database', () => ({getPrisma: () => prisma}));
jest.mock('../../models/membership', () => ({lockMembership: async (_tx: any, id: string) => ({...accounts[id]})}));
jest.mock('../../models/user_account', () => ({getUserByIdWithSettings: jest.fn(async () => null)}));
jest.mock('../../resources/notification_types/membership_granted', () => jest.fn());
jest.mock('../../services/push', () => ({sendPushToUser: jest.fn()}));
jest.mock('../../services/admin_audit', () => ({recordAdminAction: jest.fn()}));
jest.mock('../../services/logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn()}}));
jest.mock('../../util/request', () => ({extractIp: () => '10.0.0.1'}));
jest.mock('../../services/rate_limit', () => ({
	checkRateLimit: async (key: string, max: number) => {
		counters[key] = (counters[key] ?? 0) + 1;
		return {allowed: counters[key] <= max, count: counters[key], ttl: 1};
	},
	refundRateLimit: async (key: string) => {
		counters[key]--;
	},
}));

import {PromoCodeResolver} from '../PromoCode.resolver';

const DAY = 24 * 60 * 60 * 1000;
const free = {is_pro: false, pro_expires_at: null, is_premium: false, premium_expires_at: null, iap_product_id: null};
const code = (n: number, over: any = {}) => ({
	id: `p${n}`,
	code: `ABCD-${String(2000 + n).replace(/[01]/g, 'Z')}${n}`,
	membership_type: 'pro',
	duration_minutes: 90 * 1440,
	max_uses: 1,
	current_uses: 0,
	is_active: true,
	expires_at: null,
	wca_gift_campaign_id: 'c1',
	wca_gift_audience: 'family',
	...over,
});
const redeem = (user: string, text: string) => {
	accounts[user] = accounts[user] ?? {...free};
	return new PromoCodeResolver().redeemPromoCode({user: {id: user}, req: {}} as any, text);
};

beforeEach(() => {
	codes = [];
	redemptions = [];
	accounts = {};
	counters = {};
});

it('lets 40 people on one IP redeem their own codes', async () => {
	for (let i = 0; i < 40; i++) {
		codes.push(code(i));
		await expect(redeem(`u${i}`, codes[i].code)).resolves.toMatchObject({success: true});
	}
	expect(counters['promo:ip:10.0.0.1']).toBe(0);
});

it('still stops guessing: 10 wrong codes a member, 30 an IP, then even a right one', async () => {
	codes.push(code(1));
	for (let i = 0; i < 10; i++) await expect(redeem('guesser', `WRONG${i}`)).rejects.toThrow('invalid_code');
	await expect(redeem('guesser', codes[0].code)).rejects.toThrow('too_many_attempts');

	counters = {};
	for (let i = 0; i < 30; i++) await expect(redeem(`g${i}`, 'WRONG')).rejects.toThrow('invalid_code');
	await expect(redeem('fresh', codes[0].code)).rejects.toThrow('too_many_attempts');
	expect(codes[0].current_uses).toBe(0);
});

it('counts a used-up, switched-off or expired code as a wrong guess', async () => {
	codes.push(code(1, {current_uses: 1}), code(2, {is_active: false}), code(3, {expires_at: new Date(Date.now() - 1000)}));
	await expect(redeem('a', codes[0].code)).rejects.toThrow('max_uses');
	await expect(redeem('a', codes[1].code)).rejects.toThrow('invalid_code');
	await expect(redeem('a', codes[2].code)).rejects.toThrow('invalid_code');
	expect(counters['promo:user:a']).toBe(3);
	expect(accounts.a.is_pro).toBe(false);
	expect(redemptions).toHaveLength(0);
});

it('gives one use to one of two people who send it together', async () => {
	codes.push(code(1));
	const results = await Promise.allSettled([redeem('a', codes[0].code), redeem('b', codes[0].code)]);
	expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
	expect([accounts.a.is_pro, accounts.b.is_pro].filter(Boolean)).toHaveLength(1);
	expect(redemptions).toHaveLength(1);
});

it('does not burn a second family card on the same account, and lets a staff card through', async () => {
	codes.push(code(1), code(2), code(3, {wca_gift_audience: 'staff', duration_minutes: 365 * 1440}));
	await redeem('a', codes[0].code);
	await expect(redeem('a', codes[0].code)).rejects.toThrow('already_used');
	await expect(redeem('a', codes[1].code)).rejects.toThrow('already_used_gift');
	expect(codes[1].current_uses).toBe(0);
	expect(counters['promo:user:a']).toBe(0);
	const res = await redeem('a', codes[2].code);
	expect(Math.round((res.expires_at!.getTime() - Date.now()) / DAY)).toBe(365);
});

it('never shortens: a 90-day code on a year of Pro changes nothing', async () => {
	const year = new Date(Date.now() + 365 * DAY);
	accounts.a = {...free, is_pro: true, pro_expires_at: year};
	codes.push(code(1, {wca_gift_campaign_id: null, wca_gift_audience: null}));
	expect((await redeem('a', codes[0].code)).expires_at).toEqual(year);
	expect(accounts.a.pro_expires_at).toEqual(year);
});

it('keeps a printed card for someone else when it would add nothing', async () => {
	accounts.year = {...free, is_pro: true, pro_expires_at: new Date(Date.now() + 365 * DAY)};
	accounts.lifetime = {...free, is_pro: true};
	accounts.premium = {...free, is_premium: true};
	codes.push(code(1));
	for (const who of ['year', 'lifetime', 'premium']) {
		await expect(redeem(who, codes[0].code)).rejects.toThrow('already_longer');
		expect(counters[`promo:user:${who}`]).toBe(0);
	}
	expect(codes[0].current_uses).toBe(0);
	expect(redemptions).toHaveLength(0);
	await expect(redeem('b', codes[0].code)).resolves.toMatchObject({success: true});
});
