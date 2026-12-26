// What the stores were paid, read from RevenueCat's webhook events, and the totals the
// admin dashboard shows. Pure, tested in __tests__/store_revenue.test.ts.
import {IapPlanTier, planFromProductId} from './pro_membership';

export type StorePaymentKind = 'payment' | 'refund' | 'trial';

/** The fields of a RevenueCat webhook event that carry money. */
export interface MoneyEvent {
	type: string;
	product_id?: string;
	store?: string;
	environment?: string;
	period_type?: string;
	currency?: string | null;
	price?: number | null; // USD
	price_in_purchased_currency?: number | null;
	tax_percentage?: number | null;
	commission_percentage?: number | null;
	purchased_at_ms?: number;
	event_timestamp_ms?: number;
}

export interface StorePaymentRecord {
	kind: StorePaymentKind;
	platform: 'ios' | 'android';
	plan: IapPlanTier;
	currency: string;
	gross_usd: number;
	net_usd: number;
	gross_local: number;
	net_local: number;
	paid_at: Date;
}

export interface RevenueBucket {
	/** YYYY-MM, Istanbul calendar. */
	month: string;
	plan: string;
	payments: number;
	refunds: number;
	gross_usd: number;
	net_usd: number;
	/** null until one payment in lira has shown the rate. */
	gross_try: number | null;
	net_try: number | null;
}

export interface StoreMemberCount {
	plan: string;
	paying: number;
	trial: number;
	/** Of `paying` and `trial`: renewal switched off, Pro ends with the period. */
	cancelled: number;
}

const PURCHASE_EVENTS = ['INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE'];

/**
 * The payment an event reports, or null when it moves no money. PRODUCT_CHANGE is left
 * out: the store sends the charge of a plan change as its own purchase or renewal.
 * Sandbox purchases reach the same webhook and are not money.
 */
export function paymentFromEvent(event: MoneyEvent): StorePaymentRecord | null {
	if (event.environment !== 'PRODUCTION') return null;
	const platform = ['APP_STORE', 'MAC_APP_STORE'].includes(event.store) ? 'ios' : event.store === 'PLAY_STORE' ? 'android' : null;
	if (!platform) return null;

	const isPurchase = PURCHASE_EVENTS.includes(event.type);
	const isRefund = event.type === 'CANCELLATION' && event.price < 0;
	// Apple took a refund back: the price comes again, positive, and cancels the refund out.
	const isReversal = event.type === 'REFUND_REVERSED';
	if (!isPurchase && !isRefund && !isReversal) return null;

	const isTrial = isPurchase && event.period_type === 'TRIAL';
	if (!isTrial && !event.price) return null;

	const gross_usd = event.price ?? 0;
	const gross_local = event.price_in_purchased_currency ?? 0;
	// RevenueCat's own proceeds formula; both shares are of the full price.
	const kept = 1 - (event.tax_percentage ?? 0) - (event.commission_percentage ?? 0);

	return {
		kind: isRefund ? 'refund' : isTrial ? 'trial' : 'payment',
		platform,
		plan: planFromProductId(event.product_id).tier,
		currency: event.currency ?? 'USD',
		gross_usd,
		net_usd: gross_usd * kept,
		gross_local,
		net_local: gross_local * kept,
		// A refund counts in the month it was given back, not the month of the purchase.
		paid_at: new Date((isRefund || isReversal ? event.event_timestamp_ms : event.purchased_at_ms) ?? Date.now()),
	};
}

type RevenueRow = Omit<StorePaymentRecord, 'kind' | 'plan' | 'platform'> & {kind: string; plan: string};

const istanbulMonth = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit'});

function monthKey(d: Date): string {
	const parts = istanbulMonth.formatToParts(d);
	const part = (type: string) => parts.find((p) => p.type === type).value;
	return `${part('year')}-${part('month')}`;
}

/**
 * Totals per month and plan. A payment in another currency is turned into lira with the
 * rate of the lira payment nearest in time, so an old month keeps the rate of its day.
 */
export function summarizeRevenue(rows: RevenueRow[]): RevenueBucket[] {
	const money = rows.filter((r) => r.kind !== 'trial');
	const rates = money
		.filter((r) => r.currency === 'TRY')
		.map((r) => ({at: r.paid_at.getTime(), rate: r.gross_local / r.gross_usd}));

	const toLira = (r: RevenueRow, local: number, usd: number): number | null => {
		if (r.currency === 'TRY') return local;
		if (rates.length === 0) return null;
		const at = r.paid_at.getTime();
		return usd * rates.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a)).rate;
	};

	const buckets = new Map<string, RevenueBucket>();
	for (const r of money) {
		const month = monthKey(r.paid_at);
		const key = `${month} ${r.plan}`;
		let b = buckets.get(key);
		if (!b) {
			b = {month, plan: r.plan, payments: 0, refunds: 0, gross_usd: 0, net_usd: 0, gross_try: 0, net_try: 0};
			buckets.set(key, b);
		}
		if (r.kind === 'refund') b.refunds++;
		else b.payments++;
		b.gross_usd += r.gross_usd;
		b.net_usd += r.net_usd;
		const gross = toLira(r, r.gross_local, r.gross_usd);
		const net = toLira(r, r.net_local, r.net_usd);
		b.gross_try = gross === null ? null : b.gross_try + gross;
		b.net_try = net === null ? null : b.net_try + net;
	}
	return [...buckets.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** Store members by plan. In a trial = the last thing the store reported for them was a trial. */
export function countStoreMembers(
	members: {id: string; iap_product_id: string; iap_cancellation_at: Date | null}[],
	payments: {user_id: string | null; kind: string; paid_at: Date}[]
): StoreMemberCount[] {
	const last = new Map<string, {kind: string; paid_at: Date}>();
	for (const p of payments) {
		if (!p.user_id) continue;
		const seen = last.get(p.user_id);
		if (!seen || p.paid_at > seen.paid_at) last.set(p.user_id, p);
	}

	const counts = new Map<string, StoreMemberCount>();
	for (const m of members) {
		const plan = planFromProductId(m.iap_product_id).tier;
		const c = counts.get(plan) ?? {plan, paying: 0, trial: 0, cancelled: 0};
		if (last.get(m.id)?.kind === 'trial') c.trial++;
		else c.paying++;
		// A lifetime buyer cancelling the old subscription loses nothing.
		if (m.iap_cancellation_at && plan !== 'lifetime') c.cancelled++;
		counts.set(plan, c);
	}
	return [...counts.values()];
}
