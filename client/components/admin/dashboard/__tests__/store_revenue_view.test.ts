import {memberTotals, revenueOf} from '../store_revenue_view';

const bucket = (month: string, plan: string, net: number | null, over = {}) => ({
	month,
	plan,
	payments: 1,
	refunds: 0,
	gross_usd: 2,
	net_usd: 1,
	gross_try: net === null ? null : net * 2,
	net_try: net,
	...over,
});

describe('revenueOf', () => {
	const buckets = [bucket('2026-11', 'monthly', 50), bucket('2026-12', 'monthly', 60, {refunds: 1}), bucket('2026-12', 'unknown', 5)];

	it('keeps one month apart and lists every plan', () => {
		const {total, plans} = revenueOf(buckets, '2026-12');
		expect(total).toMatchObject({payments: 2, refunds: 1, net_try: 65});
		expect(plans.map((p) => [p.plan, p.net_try])).toEqual([['lifetime', 0], ['yearly', 0], ['monthly', 60]]);
	});

	it('adds everything up without a month', () => {
		expect(revenueOf(buckets, null).total.net_try).toBe(115);
	});

	it('has no lira total when one part has none', () => {
		expect(revenueOf([bucket('2026-12', 'monthly', null), bucket('2026-12', 'yearly', 5)], null).total).toMatchObject({net_try: null, net_usd: 2});
	});
});

it('memberTotals adds trials and cancelled renewals over the plans', () => {
	expect(
		memberTotals([
			{plan: 'monthly', paying: 14, trial: 1, cancelled: 5},
			{plan: 'yearly', paying: 4, trial: 1, cancelled: 1},
		])
	).toEqual({
		plans: [{plan: 'lifetime', paying: 0}, {plan: 'yearly', paying: 4}, {plan: 'monthly', paying: 14}],
		trial: 2,
		cancelled: 6,
	});
});
