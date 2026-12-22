// What a refund (or the end of a subscription) does to a member's Pro, decided from
// plain rows. Pure on purpose, like pro_gift_rules.ts.
//
// pro_expires_at holds one date, the later of the store's and everyone else's (admin,
// promo code, gift), so on a refund the two have to be told apart again.

import {baseProductId, planFromProductId} from './pro_membership';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The purchase a store event is about. */
export interface StorePurchase {
	productId: string | null;
	originalTxId: string | null;
	/** Start of the period the event is about. */
	purchasedAt: Date;
}

export interface StoreAccount {
	is_pro: boolean;
	pro_expires_at: Date | null;
	iap_product_id: string | null;
	iap_original_tx_id: string | null;
}

/** Pro given outside the stores. */
export interface ProGrant {
	at: Date;
	/** null = never ends. */
	until: Date | null;
	/** An admin action sets the end date outright; a code or a gift only ever moves it later. */
	replaces: boolean;
}

export interface ProLeft {
	is_pro: boolean;
	pro_expires_at: Date | null;
}

const NOTHING_LEFT: ProLeft = {is_pro: false, pro_expires_at: null};

function isLifetime(productId: string | null): boolean {
	return planFromProductId(productId).tier === 'lifetime';
}

/**
 * Is the event about the purchase the member's Pro stands on? A monthly plan that is
 * refunded or runs out after its owner bought lifetime must not touch the lifetime.
 */
export function isCurrentPurchase(account: StoreAccount, purchase: StorePurchase): boolean {
	// A subscription still renewing next to a lifetime purchase overwrites the product
	// fields, but the endless Pro is the lifetime's.
	const endless = account.is_pro && account.pro_expires_at === null;
	if (endless && isLifetime(purchase.productId) && !isLifetime(account.iap_product_id)) return true;

	if (!account.iap_product_id) return false;
	// A sync from the RevenueCat REST API leaves no transaction id, hence the product.
	if (account.iap_original_tx_id && purchase.originalTxId) {
		return account.iap_original_tx_id === purchase.originalTxId;
	}
	return baseProductId(account.iap_product_id) === baseProductId(purchase.productId);
}

/** The end date the grants alone would have left. Epoch when there are none. */
function grantedUntil(grants: ProGrant[]): Date | null {
	let until: Date | null = new Date(0);
	for (const grant of [...grants].sort((a, b) => a.at.getTime() - b.at.getTime())) {
		if (grant.replaces) until = grant.until;
		else if (until !== null && (grant.until === null || grant.until > until)) until = grant.until;
	}
	return until;
}

/**
 * The money went back, so the store's share of Pro ends now. The event's own end date is
 * no help (RevenueCat pulls it back to the refund), but a paid period cannot outlast its
 * plan: a later date was never the store's and stays. Otherwise the date is the store's
 * and only what the grants give on their own is left.
 */
export function proLeftAfterRefund(
	account: StoreAccount,
	purchase: StorePurchase,
	grants: ProGrant[],
	now: Date = new Date()
): ProLeft {
	const stored = account.pro_expires_at;
	if (stored === null && !account.is_pro) return NOTHING_LEFT;

	const {tier} = planFromProductId(purchase.productId);
	let fromStore: boolean;
	if (tier === 'lifetime') {
		fromStore = stored === null;
	} else {
		// Longest month or year, plus a day.
		const longestPeriodMs = (tier === 'monthly' ? 32 : 367) * DAY_MS;
		fromStore = stored !== null && stored.getTime() <= purchase.purchasedAt.getTime() + longestPeriodMs;
	}

	const until = fromStore ? grantedUntil(grants) : stored;
	return until === null || until > now ? {is_pro: true, pro_expires_at: until} : NOTHING_LEFT;
}

/** A period that ran out on its own: a date still ahead, or Pro that never ends, came from elsewhere. */
export function proLeftAfterExpiration(
	account: StoreAccount,
	purchase: StorePurchase,
	now: Date = new Date()
): ProLeft {
	const stored = account.pro_expires_at;
	const stays = stored === null ? account.is_pro && !isLifetime(purchase.productId) : stored > now;
	return stays ? {is_pro: true, pro_expires_at: stored} : NOTHING_LEFT;
}
