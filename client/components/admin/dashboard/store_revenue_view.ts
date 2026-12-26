// Shaping for the dashboard's store revenue section. Pure, tested in
// __tests__/store_revenue_view.test.ts.

export interface RevenueBucket {
	month: string;
	plan: string;
	payments: number;
	refunds: number;
	gross_usd: number;
	net_usd: number;
	gross_try: number | null;
	net_try: number | null;
}

export type RevenueTotals = Omit<RevenueBucket, 'month' | 'plan'>;

export interface StoreMemberCount {
	plan: string;
	paying: number;
	trial: number;
	cancelled: number;
}

/** Shown even when a plan sold nothing, so the table keeps its shape from month to month. */
export const PLANS = ['lifetime', 'yearly', 'monthly'];

function sum(buckets: RevenueBucket[]): RevenueTotals {
	const total: RevenueTotals = {payments: 0, refunds: 0, gross_usd: 0, net_usd: 0, gross_try: 0, net_try: 0};
	for (const b of buckets) {
		total.payments += b.payments;
		total.refunds += b.refunds;
		total.gross_usd += b.gross_usd;
		total.net_usd += b.net_usd;
		total.gross_try = total.gross_try === null || b.gross_try === null ? null : total.gross_try + b.gross_try;
		total.net_try = total.net_try === null || b.net_try === null ? null : total.net_try + b.net_try;
	}
	return total;
}

/** One month (YYYY-MM) or, with null, everything on record. A product with no known plan counts in the total only. */
export function revenueOf(buckets: RevenueBucket[], month: string | null) {
	const scope = month === null ? buckets : buckets.filter((b) => b.month === month);
	return {
		total: sum(scope),
		plans: PLANS.map((plan) => ({plan, ...sum(scope.filter((b) => b.plan === plan))})),
	};
}

export function memberTotals(counts: StoreMemberCount[]) {
	return {
		plans: PLANS.map((plan) => ({plan, paying: counts.find((c) => c.plan === plan)?.paying ?? 0})),
		trial: counts.reduce((n, c) => n + c.trial, 0),
		cancelled: counts.reduce((n, c) => n + c.cancelled, 0),
	};
}
