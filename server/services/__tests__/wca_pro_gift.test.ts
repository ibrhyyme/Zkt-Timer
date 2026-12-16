// The WCA competition gift end to end, over an in-memory database that keeps the three
// uniques of WcaProGift. WCA itself is the only thing faked with a canned answer.

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2027-01-15T12:00:00Z');
const at = (days: number) => new Date(NOW.getTime() + days * DAY);

let campaigns: any[];
let gifts: any[];
let accounts: Record<string, any>;
let integrations: any[];
let codes: any[];

const unique = (row: any) => {
	for (const key of ['wca_user_id', 'wca_id', 'user_id']) {
		if (row[key] && gifts.some((g) => g[key] === row[key])) throw Object.assign(new Error('unique'), {code: 'P2002'});
	}
};

const tables: any = {
	$queryRaw: async () => [],
	userAccount: {
		findUnique: async ({where}: any) => (accounts[where.id] ? {...accounts[where.id]} : null),
		update: async ({where, data}: any) => Object.assign(accounts[where.id], data),
	},
	wcaProGift: {
		create: async ({data}: any) => {
			unique(data);
			gifts.push({id: `g${gifts.length + 1}`, ...data});
		},
		findUnique: async ({where}: any) => gifts.find((g) => g.user_id === where.user_id) ?? null,
		findMany: async ({where}: any) =>
			where.status
				? gifts
						.filter((g) => g.status === where.status && g.user_id)
						.map((g) => ({...g, campaign: campaigns.find((c) => c.id === g.campaign_id)}))
				: gifts.filter((g) => where.user_id.in.includes(g.user_id)),
		updateMany: async ({where, data}: any) => {
			const hit = gifts.filter((g) => g.id === where.id && g.status === where.status);
			hit.forEach((g) => Object.assign(g, data));
			return {count: hit.length};
		},
	},
	wcaProGiftCampaign: {
		// Copies, like a real read: a later update must not change what the caller holds.
		findMany: async ({where}: any) =>
			campaigns.filter((c) => !c.closed_at && c.closes_at > where.closes_at.gt).map((c) => ({...c})),
		update: async ({where, data}: any) => {
			const c = campaigns.find((x) => x.id === where.id);
			Object.assign(c, data);
			return {...c};
		},
		updateMany: async ({where}: any) => {
			const over = campaigns.filter((c) => c.closes_at <= where.closes_at.lte);
			over.forEach((c) => (c.roster = null));
			return {count: over.length};
		},
	},
	promoCode: {
		createMany: async ({data}: any) => {
			codes.push(...data);
			return {count: data.length};
		},
		updateMany: async ({where, data}: any) => {
			const hit = codes.filter(
				(c) => c.wca_gift_campaign_id === where.wca_gift_campaign_id && c.wca_gift_audience === where.wca_gift_audience
			);
			hit.forEach((c) => Object.assign(c, data));
			return {count: hit.length};
		},
	},
	integration: {findMany: async () => integrations},
};
const prisma = {...tables, $transaction: async (fn: any) => fn(tables)};
jest.mock('../../database', () => ({getPrisma: () => prisma}));
jest.mock('../logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
jest.mock('../redis', () => ({RedisNamespace: {}, createRedisKey: jest.fn()}));
jest.mock('../../models/user_account', () => ({getUserByIdWithSettings: jest.fn(async (id: string) => ({id}))}));
const sendPushToUser = jest.fn();
jest.mock('../push', () => ({sendPushToUser: (...a: any[]) => sendPushToUser(...a)}));
jest.mock('../../resources/notification_types/wca_pro_gift', () =>
	jest.fn().mockImplementation((_input: any, competition: string, until: Date) => ({
		send: jest.fn(),
		subject: () => 'ready',
		inAppMessage: () => `${competition} ${until.toISOString()}`,
	}))
);
const fetchCompetitionWcif = jest.fn();
jest.mock('../WcaApiService', () => ({WcaApiService: {fetchCompetitionWcif: (...a: any[]) => fetchCompetitionWcif(...a)}}));

import {claimWcaProGift, createGiftCodes, giftClosesAt, parseWcaCompetitionId, runWcaProGiftTick, setGiftOpen} from '../wca_pro_gift';

const person = (wcaUserId: number, wcaId: string | null, status = 'accepted') => ({
	registrantId: wcaUserId,
	wcaUserId,
	wcaId,
	name: 'Someone',
	registration: {status, eventIds: ['333']},
});
const wcif = (persons: any[], startDate = '2027-01-16', numberOfDays = 2) => ({
	id: 'WinterOpen2027',
	name: 'Winter Open 2027',
	persons,
	schedule: {startDate, numberOfDays, venues: []},
});
const campaign = (over: any = {}) => ({
	id: 'c1',
	competition_id: 'WinterOpen2027',
	competition_name: 'Winter Open 2027',
	start_date: new Date('2027-01-16T00:00:00Z'),
	end_date: new Date('2027-01-17T00:00:00Z'),
	closes_at: new Date('2027-01-19T00:00:00Z'),
	closed_at: null,
	days: 90,
	roster: null,
	roster_count: 0,
	roster_synced_at: null,
	...over,
});
const free = {is_pro: false, pro_expires_at: null, is_premium: false, premium_expires_at: null, iap_product_id: null};
const link = (user_id: string, wca_user_id: string, wca_id: string | null = null) => ({user_id, service_name: 'wca', wca_user_id, wca_id});

beforeEach(() => {
	jest.clearAllMocks();
	campaigns = [campaign()];
	gifts = [];
	codes = [];
	accounts = {ada: {...free}, bob: {...free}};
	integrations = [link('ada', '11', '2019ADAA01')];
	fetchCompetitionWcif.mockResolvedValue(wcif([person(11, '2019ADAA01')]));
});

describe('who gets it', () => {
	it('gives a registered member 90 days from today and tells them', async () => {
		await runWcaProGiftTick(NOW);
		await new Promise(setImmediate);
		expect(accounts.ada).toMatchObject({is_pro: true, pro_expires_at: at(90)});
		expect(gifts).toEqual([expect.objectContaining({user_id: 'ada', wca_user_id: '11', status: 'granted'})]);
		expect(sendPushToUser).toHaveBeenCalledTimes(1);
	});

	it('gives nothing to a member who is not registered', async () => {
		integrations.push(link('bob', '22', '2018BOBB01'));
		await runWcaProGiftTick(NOW);
		expect(accounts.bob.is_pro).toBe(false);
		await claimWcaProGift('bob', {wcaId: '2018BOBB01', wcaUserId: '22'}, NOW);
		expect(accounts.bob.is_pro).toBe(false);
	});

	it('gives nothing for a pending or removed registration until it is accepted', async () => {
		fetchCompetitionWcif.mockResolvedValue(wcif([person(11, '2019ADAA01', 'pending'), person(12, null, 'deleted')]));
		await runWcaProGiftTick(NOW);
		expect(gifts).toHaveLength(0);

		fetchCompetitionWcif.mockResolvedValue(wcif([person(11, '2019ADAA01')]));
		await runWcaProGiftTick(new Date(NOW.getTime() + 11 * 60 * 1000));
		expect(accounts.ada.is_pro).toBe(true);
	});

	it('hands it over at sign-in from the stored list, without asking WCA', async () => {
		integrations = [];
		await runWcaProGiftTick(NOW);
		expect(gifts).toHaveLength(0);
		fetchCompetitionWcif.mockClear();
		// A newcomer: no WCA ID yet, only the account number.
		campaigns[0].roster.push({registrantId: 33, wcaId: null, wcaUserId: 33});
		await claimWcaProGift('bob', {wcaId: null, wcaUserId: '33'}, NOW);
		expect(accounts.bob).toMatchObject({is_pro: true, pro_expires_at: at(90)});
		expect(fetchCompetitionWcif).not.toHaveBeenCalled();
	});
});

describe('once in a life', () => {
	it('gives nothing at a second competition', async () => {
		await runWcaProGiftTick(NOW);
		const first = accounts.ada.pro_expires_at;
		campaigns.push(campaign({id: 'c2', competition_id: 'SpringOpen2027', closes_at: at(60), start_date: at(50), end_date: at(51)}));
		fetchCompetitionWcif.mockResolvedValue(wcif([person(11, '2019ADAA01')], '2027-03-06'));
		await runWcaProGiftTick(at(30));
		await claimWcaProGift('ada', {wcaId: '2019ADAA01', wcaUserId: '11'}, at(30));
		expect(gifts).toHaveLength(1);
		expect(accounts.ada.pro_expires_at).toEqual(first);
	});

	it('gives nothing to the same person on a new account', async () => {
		await runWcaProGiftTick(NOW);
		// The old account was deleted: the row stays without its member.
		gifts[0].user_id = null;
		await claimWcaProGift('bob', {wcaId: '2019ADAA01', wcaUserId: '11'}, NOW);
		expect(accounts.bob.is_pro).toBe(false);
	});
});

describe('members who already have Pro', () => {
	it('keeps the year of a staff code', async () => {
		accounts.ada = {...free, is_pro: true, pro_expires_at: at(365)};
		await runWcaProGiftTick(NOW);
		expect(accounts.ada.pro_expires_at).toEqual(at(365));
		expect(gifts[0]).toMatchObject({status: 'skipped', skip_reason: 'longer'});
		expect(sendPushToUser).not.toHaveBeenCalled();
	});

	it('waits for a store subscription and starts when it ends, even after the gift closed', async () => {
		accounts.ada = {...free, is_pro: true, pro_expires_at: at(20), iap_product_id: 'zkt_pro_monthly'};
		await runWcaProGiftTick(NOW);
		expect(gifts[0].status).toBe('deferred_store');
		expect(accounts.ada.pro_expires_at).toEqual(at(20));

		Object.assign(accounts.ada, {...free});
		await runWcaProGiftTick(at(21));
		expect(gifts[0]).toMatchObject({status: 'granted', pro_until: at(111)});
		expect(accounts.ada).toMatchObject({is_pro: true, pro_expires_at: at(111)});
	});
});

describe('closing', () => {
	it('stays open through the day after the last day', () => {
		expect(giftClosesAt(new Date('2027-01-17T00:00:00Z'))).toEqual(new Date('2027-01-19T00:00:00Z'));
	});

	it('gives nothing once it is over, and drops the registration list', async () => {
		campaigns = [campaign({roster: [{registrantId: 11, wcaId: '2019ADAA01', wcaUserId: 11}]})];
		const after = new Date('2027-01-19T00:00:01Z');
		await claimWcaProGift('ada', {wcaId: '2019ADAA01', wcaUserId: '11'}, after);
		await runWcaProGiftTick(after);
		expect(accounts.ada.is_pro).toBe(false);
		expect(fetchCompetitionWcif).not.toHaveBeenCalled();
		expect(campaigns[0].roster).toBeNull();
	});

	it('closes family codes with the gift and leaves staff codes', async () => {
		await createGiftCodes(campaigns[0], 'family', 2, 90, 'admin');
		await createGiftCodes(campaigns[0], 'staff', 1, 365, 'admin');
		await setGiftOpen('c1', false, NOW);
		expect(codes.map((c) => c.expires_at)).toEqual([NOW, NOW, null]);
		await setGiftOpen('c1', true, NOW);
		expect(codes[0].expires_at).toEqual(campaigns[0].closes_at);
	});

	it('moves the last day with the competition', async () => {
		await createGiftCodes(campaigns[0], 'family', 1, 90, 'admin');
		fetchCompetitionWcif.mockResolvedValue(wcif([person(11, '2019ADAA01')], '2027-02-06'));
		await runWcaProGiftTick(NOW);
		expect(campaigns[0].closes_at).toEqual(new Date('2027-02-09T00:00:00Z'));
		expect(codes[0].expires_at).toEqual(new Date('2027-02-09T00:00:00Z'));
	});
});

describe('registration list', () => {
	it('keeps the stored list when WCA fails or answers empty', async () => {
		await runWcaProGiftTick(NOW);
		const later = new Date(NOW.getTime() + 11 * 60 * 1000);
		fetchCompetitionWcif.mockResolvedValue(wcif([]));
		await runWcaProGiftTick(later);
		fetchCompetitionWcif.mockResolvedValue(null);
		await runWcaProGiftTick(later);
		expect(campaigns[0].roster).toHaveLength(1);
	});

	it('does not read WCA again within ten minutes', async () => {
		await runWcaProGiftTick(NOW);
		await runWcaProGiftTick(new Date(NOW.getTime() + 5 * 60 * 1000));
		expect(fetchCompetitionWcif).toHaveBeenCalledTimes(1);
	});
});

it('makes single-use codes without look-alike characters', async () => {
	await createGiftCodes(campaigns[0], 'family', 200, 90, 'admin');
	expect(new Set(codes.map((c) => c.code)).size).toBe(200);
	for (const c of codes) {
		expect(c.code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
		expect(c).toMatchObject({max_uses: 1, duration_minutes: 90 * 1440, membership_type: 'pro'});
	}
});

it('reads a competition id or a pasted WCA address', () => {
	expect(parseWcaCompetitionId('WinterOpen2027')).toBe('WinterOpen2027');
	expect(parseWcaCompetitionId('https://www.worldcubeassociation.org/competitions/WinterOpen2027/register')).toBe('WinterOpen2027');
	expect(parseWcaCompetitionId('../persons/2019ADAA01')).toBeNull();
	expect(parseWcaCompetitionId('zkt-bursa')).toBeNull();
});
