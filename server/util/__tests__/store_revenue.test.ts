import {countStoreMembers, paymentFromEvent, summarizeRevenue} from '../store_revenue';

const purchase = {
	type: 'RENEWAL',
	product_id: 'zkt_pro_monthly:monthly-autorenewing',
	store: 'PLAY_STORE',
	environment: 'PRODUCTION',
	period_type: 'NORMAL',
	currency: 'TRY',
	price: 1.94,
	price_in_purchased_currency: 99.99,
	tax_percentage: 0.1667,
	commission_percentage: 0.125,
	purchased_at_ms: Date.parse('2026-12-10T10:00:00Z'),
};

describe('paymentFromEvent', () => {
	it('keeps the price and what is left after tax and the store share', () => {
		const p = paymentFromEvent(purchase);
		expect(p).toMatchObject({kind: 'payment', platform: 'android', plan: 'monthly', gross_local: 99.99});
		expect(p.net_local).toBeCloseTo(70.82, 1);
		expect(p.paid_at.toISOString()).toBe('2026-12-10T10:00:00.000Z');
	});

	it('puts the money back when Apple reverses a refund', () => {
		const at = Date.UTC(2026, 11, 20);
		const p = paymentFromEvent({...purchase, type: 'REFUND_REVERSED', event_timestamp_ms: at});
		expect(p).toMatchObject({kind: 'payment', gross_usd: purchase.price, paid_at: new Date(at)});
	});

	it('counts a refund negative, on the day it was given back', () => {
		const p = paymentFromEvent({
			...purchase,
			type: 'CANCELLATION',
			price: -1.94,
			price_in_purchased_currency: -99.99,
			event_timestamp_ms: Date.parse('2027-01-03T10:00:00Z'),
		});
		expect(p.kind).toBe('refund');
		expect(p.net_usd).toBeLessThan(0);
		expect(p.paid_at.toISOString()).toBe('2027-01-03T10:00:00.000Z');
	});

	it('keeps a trial start without money', () => {
		expect(paymentFromEvent({...purchase, type: 'INITIAL_PURCHASE', period_type: 'TRIAL', price: 0, price_in_purchased_currency: 0})).toMatchObject({
			kind: 'trial',
			gross_usd: 0,
			net_usd: 0,
		});
	});

	it.each([
		['a sandbox purchase', {environment: 'SANDBOX'}],
		['a plan change notice', {type: 'PRODUCT_CHANGE'}],
		['switching the renewal off', {type: 'CANCELLATION', price: 0}],
		['an unknown price', {price: null}],
	])('ignores %s', (_, over) => {
		expect(paymentFromEvent({...purchase, ...over})).toBeNull();
	});
});

const row = (over: any) => ({
	kind: 'payment',
	plan: 'monthly',
	currency: 'TRY',
	gross_usd: 2,
	net_usd: 1,
	gross_local: 100,
	net_local: 50,
	paid_at: new Date('2026-12-10T10:00:00Z'),
	...over,
});

describe('summarizeRevenue', () => {
	it('splits by Istanbul month and plan, takes refunds off and leaves trials out', () => {
		const result = summarizeRevenue([
			row({}),
			row({kind: 'refund', gross_usd: -2, net_usd: -1, gross_local: -100, net_local: -50}),
			row({}),
			row({kind: 'trial', gross_usd: 0, net_usd: 0, gross_local: 0, net_local: 0}),
			row({plan: 'yearly'}),
			// 00:30 on 1 January in Istanbul.
			row({paid_at: new Date('2026-12-31T21:30:00Z')}),
		]);
		expect(result.map((b) => [b.month, b.plan, b.payments, b.refunds, b.gross_try, b.net_try])).toEqual([
			['2026-12', 'monthly', 2, 1, 100, 50],
			['2026-12', 'yearly', 1, 0, 100, 50],
			['2027-01', 'monthly', 1, 0, 100, 50],
		]);
	});

	it('turns foreign money into lira with the nearest lira payment', () => {
		const result = summarizeRevenue([
			row({plan: 'yearly', gross_local: 80, paid_at: new Date('2026-05-01T00:00:00Z')}),
			row({plan: 'yearly', gross_local: 100, paid_at: new Date('2026-12-01T00:00:00Z')}),
			row({plan: 'lifetime', currency: 'USD', gross_usd: 10, net_usd: 7, paid_at: new Date('2026-06-01T00:00:00Z')}),
		]);
		expect(result.find((b) => b.plan === 'lifetime')).toMatchObject({gross_try: 400, net_try: 280});
	});

	it('has no lira amount before any lira payment', () => {
		expect(summarizeRevenue([row({currency: 'EUR'})])[0]).toMatchObject({gross_usd: 2, gross_try: null, net_try: null});
	});
});

describe('countStoreMembers', () => {
	it('tells a running trial from a paying member', () => {
		const member = (id: string, plan: string, cancelled = false) => ({
			id,
			iap_product_id: `zkt_pro_${plan}`,
			iap_cancellation_at: cancelled ? new Date() : null,
		});
		const payments = [
			{user_id: 'converted', kind: 'trial', paid_at: new Date('2026-12-01')},
			{user_id: 'converted', kind: 'payment', paid_at: new Date('2026-12-08')},
			{user_id: 'trying', kind: 'trial', paid_at: new Date('2026-12-24')},
			{user_id: null, kind: 'payment', paid_at: new Date('2026-12-24')},
		];
		expect(
			countStoreMembers([member('converted', 'yearly'), member('trying', 'yearly', true), member('old', 'lifetime', true)], payments)
		).toEqual([
			{plan: 'yearly', paying: 1, trial: 1, cancelled: 1},
			{plan: 'lifetime', paying: 1, trial: 0, cancelled: 0},
		]);
	});
});
