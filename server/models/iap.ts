import {getPrisma} from '../database';
import {getUserByIdWithSettings} from './user_account';
import {logger} from '../services/logger';
import {sendPushToUser} from '../services/push';
import {createRedisKey, keyExistsInRedis, setKeyInRedis, RedisNamespace} from '../services/redis';
import MembershipGrantedNotification from '../resources/notification_types/membership_granted';
import {UserAccount, InternalUserAccount} from '../schemas/UserAccount.schema';
import {createI18nInstance} from '../i18n_server';
import {notifyAdminsOfProPurchase} from '../services/admin_notification';
import {baseProductId, planFromProductId, ProductPlan} from '../util/pro_membership';
import {StorePaymentRecord} from '../util/store_revenue';
import {
	isCurrentPurchase,
	proLeftAfterExpiration,
	proLeftAfterRefund,
	ProGrant,
	StorePurchase,
} from '../util/store_refund';
import {SUPPORTED_LANGUAGES} from '../../shared/i18n_language';

// Lives in util/pro_membership so the admin Pro list classifies with the same rule.
export {planFromProductId};

const SUPPORTED_LOCALES: readonly string[] = SUPPORTED_LANGUAGES;

export type IapPushKind = 'initial' | 'change' | 'silent';

const PLAN_RANK: Record<string, number> = {monthly: 1, yearly: 2, lifetime: 3, unknown: 0};

const IDEMPOTENCY_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

/**
 * Idempotency check for RevenueCat event ID.
 * Returns true if the same event arrives a second time (skip).
 */
export async function isEventProcessed(eventId: string): Promise<boolean> {
	const key = createRedisKey(RedisNamespace.IAP_EVENTS, eventId);
	const exists = await keyExistsInRedis(key);
	return exists > 0;
}

export async function markEventProcessed(eventId: string): Promise<void> {
	const key = createRedisKey(RedisNamespace.IAP_EVENTS, eventId);
	await setKeyInRedis(key, '1', IDEMPOTENCY_TTL_SECONDS);
}

/** Keeps what the store charged or gave back. The unique event id makes a retry harmless. */
export async function recordStorePayment(eventId: string, userId: string, payment: StorePaymentRecord): Promise<void> {
	const prisma = getPrisma();
	const user = await prisma.userAccount.findUnique({where: {id: userId}, select: {id: true}});
	await prisma.storePayment.createMany({
		data: [{...payment, event_id: eventId, user_id: user?.id ?? null}],
		skipDuplicates: true,
	});
}

export type IapPlatform = 'ios' | 'android';

export interface IapPurchaseUpdate {
	userId: string;
	platform: IapPlatform;
	productId: string;
	originalTxId: string | null;
	expiresAt: Date | null; // null = lifetime (non-renewing purchase)
	eventAt: Date;
}

/**
 * Called on INITIAL_PURCHASE, RENEWAL, PRODUCT_CHANGE, NON_RENEWING_PURCHASE (lifetime) events.
 * Updates is_pro=true + pro_expires_at.
 *
 * pushKind:
 *   'initial' — new purchase, "Pro welcome" notification + push
 *   'change'  — plan change (upgrade/downgrade), "upgraded/downgraded" push (push only, no DB notification)
 *   'silent'  — silent update like RENEWAL, no notification
 */
export async function applyIapPurchase(
	update: IapPurchaseUpdate,
	pushKind: IapPushKind = 'initial'
): Promise<void> {
	const prisma = getPrisma();

	const targetUser = await getUserByIdWithSettings(update.userId);
	if (!targetUser) {
		logger.warn('[IAP] User not found', {userId: update.userId});
		return;
	}

	// For pro_expires_at: max(current, new) — admin/promo Pro's duration is preserved if longer than IAP.
	// Scenario: user has admin Pro for 6 months, buys 1 month IAP -> 6 months should be preserved.
	// Lifetime (expiresAt=null) always wins.
	//
	// CRITICAL: pro_expires_at=null alone does NOT mean "lifetime" — if admin Pro was removed,
	// is_pro=false + pro_expires_at=null. User is truly Lifetime only when is_pro=true AND pro_expires_at=null.
	const currentIsPro = (targetUser as any).is_pro === true;
	const currentExpiry = (targetUser as any).pro_expires_at as Date | null | undefined;
	let newExpiry: Date | null;
	if (update.expiresAt === null) {
		// New IAP lifetime — infinite, always wins
		newExpiry = null;
	} else if (currentIsPro && currentExpiry === null) {
		// User already has true Lifetime — IAP duration is preserved even if it expires
		newExpiry = null;
	} else if (currentIsPro && currentExpiry && currentExpiry > update.expiresAt) {
		// Current Pro duration is longer — preserve it (admin/promo may be longer than IAP)
		newExpiry = currentExpiry;
	} else {
		// No Pro or current duration shorter than new IAP — use RC date
		newExpiry = update.expiresAt;
	}

	await prisma.userAccount.update({
		where: {id: update.userId},
		data: {
			is_pro: true,
			pro_expires_at: newExpiry,
			iap_platform: update.platform,
			iap_product_id: update.productId,
			iap_original_tx_id: update.originalTxId,
			iap_latest_event_at: update.eventAt,
			iap_cancellation_at: null, // clear cancel state on new purchase
			iap_billing_issue_at: null,
			iap_paused_until: null,
		},
	});

	if (pushKind === 'initial') {
		try {
			const notification = new MembershipGrantedNotification(
				{user: targetUser as unknown as UserAccount, triggeringUser: targetUser as unknown as UserAccount, sendEmail: false},
				'pro',
				newExpiry
			);
			await notification.send();
			await sendPushToUser(targetUser.id, notification.subject(), notification.inAppMessage(), {
				type: 'membership_granted',
				membershipType: 'pro',
			});
		} catch (error) {
			logger.error('[IAP] Failed to send initial push', {error, userId: update.userId});
		}

		try {
			await notifyAdminsOfProPurchase(
				targetUser as unknown as InternalUserAccount,
				planFromProductId(update.productId).tier,
				update.platform
			);
		} catch (error) {
			logger.error('[IAP] Failed to send admin Pro purchase notification', {error, userId: update.userId});
		}
	} else if (pushKind === 'change') {
		try {
			const oldPlan = planFromProductId((targetUser as any).iap_product_id);
			const newPlan = planFromProductId(update.productId);
			await sendSubscriptionChangedPush(targetUser, oldPlan, newPlan);
		} catch (error) {
			logger.error('[IAP] Failed to send change push', {error, userId: update.userId});
		}
	}
}

/**
 * Sends plan change notification on PRODUCT_CHANGE event.
 * Push only (no DB notification) — user already knows they made the change,
 * this is just confirmation. Direction: upgrade vs downgrade determines i18n key.
 */
async function sendSubscriptionChangedPush(
	targetUser: any,
	oldPlan: ProductPlan,
	newPlan: ProductPlan
): Promise<void> {
	const userLocale = (targetUser as any)?.settings?.locale;
	const locale = userLocale && SUPPORTED_LOCALES.includes(userLocale) ? userLocale : 'en';
	const i18n = createI18nInstance(locale);

	const oldRank = PLAN_RANK[oldPlan.tier] ?? 0;
	const newRank = PLAN_RANK[newPlan.tier] ?? 0;
	const direction: 'upgrade' | 'downgrade' = newRank >= oldRank ? 'upgrade' : 'downgrade';

	const titleKey = `notifications.subscription_changed.${direction}_title`;
	const bodyKey = `notifications.subscription_changed.${direction}_body`;
	const planKey = `notifications.subscription_changed.plan_${newPlan.tier}`;
	const planLabel = i18n.t(planKey) as string;

	const title = i18n.t(titleKey, {plan: planLabel}) as string;
	const body = i18n.t(bodyKey, {plan: planLabel}) as string;

	await sendPushToUser(targetUser.id, title, body, {
		type: 'subscription_changed',
		direction,
		oldPlan: oldPlan.tier,
		newPlan: newPlan.tier,
	});
}

/** Every Pro given to the member outside the stores, from the records each path leaves. */
async function loadProGrants(userId: string): Promise<ProGrant[]> {
	const prisma = getPrisma();
	const gifts = {where: {user_id: userId, status: 'granted'}, select: {granted_at: true, pro_until: true}};
	const [adminActions, redemptions, competitionGifts, wcaGifts] = await Promise.all([
		prisma.adminAuditLog.findMany({
			where: {target_user_id: userId, action: {in: ['pro_grant', 'pro_revoke', 'premium_grant']}},
			select: {action: true, details: true, created_at: true},
		}),
		prisma.promoCodeRedemption.findMany({
			where: {user_id: userId},
			select: {redeemed_at: true, promo_code: {select: {membership_type: true, duration_minutes: true}}},
		}),
		prisma.competitionProGift.findMany(gifts),
		prisma.wcaProGift.findMany(gifts),
	]);

	const grants: ProGrant[] = [];
	for (const {action, details, created_at} of adminActions) {
		// Taking Pro away and giving Premium both clear Pro: a grant that ends as it is made.
		let until: Date | null = created_at;
		if (action === 'pro_grant') {
			const {expires_at} = JSON.parse(details);
			until = expires_at ? new Date(expires_at) : null;
		}
		grants.push({at: created_at, until, replaces: true});
	}
	for (const {redeemed_at, promo_code} of redemptions) {
		if (promo_code.membership_type !== 'pro') {
			grants.push({at: redeemed_at, until: redeemed_at, replaces: true});
			continue;
		}
		const until =
			promo_code.duration_minutes > 0
				? new Date(redeemed_at.getTime() + promo_code.duration_minutes * 60000)
				: null;
		grants.push({at: redeemed_at, until, replaces: false});
	}
	for (const {granted_at, pro_until} of [...competitionGifts, ...wcaGifts]) {
		grants.push({at: granted_at, until: pro_until, replaces: false});
	}
	return grants;
}

/**
 * Called when a subscription runs out or a purchase is refunded. Ends only the Pro that
 * purchase paid for: an event about another purchase is ignored, and Pro given by an
 * admin, a promo code or a gift is kept (rules in util/store_refund.ts).
 */
export async function revokeIapPro(
	userId: string,
	purchase: StorePurchase,
	reason: 'expiration' | 'refund'
): Promise<void> {
	const prisma = getPrisma();
	const user = await prisma.userAccount.findUnique({
		where: {id: userId},
		select: {is_pro: true, pro_expires_at: true, iap_product_id: true, iap_original_tx_id: true},
	});

	if (!user) {
		logger.warn('[IAP] revokeIapPro: user not found', {userId});
		return;
	}

	if (!isCurrentPurchase(user, purchase)) {
		logger.info('[IAP] revokeIapPro skipped: Pro does not come from this purchase', {
			userId,
			reason,
			productId: purchase.productId,
		});
		return;
	}

	const left =
		reason === 'refund'
			? proLeftAfterRefund(user, purchase, await loadProGrants(userId))
			: proLeftAfterExpiration(user, purchase);

	await prisma.userAccount.update({
		where: {id: userId},
		data: {
			...left,
			iap_product_id: null,
			iap_platform: null,
			iap_original_tx_id: null,
			iap_latest_event_at: new Date(),
			iap_cancellation_at: null,
			iap_billing_issue_at: null,
		},
	});
	logger.info('[IAP] Pro revoked', {userId, reason, left});

	if (reason === 'refund') {
		// Someone who refunds lifetime may still be paying for a subscription.
		await syncEntitlementFromRevenueCat(userId, purchase.productId);
	}
}

/**
 * CANCELLATION — user cancelled but has access until period end.
 * is_pro DOES NOT CHANGE, only iap_cancellation_at is set.
 */
export async function markCancellation(userId: string, cancelledAt: Date): Promise<void> {
	const prisma = getPrisma();
	await prisma.userAccount.update({
		where: {id: userId},
		data: {
			iap_cancellation_at: cancelledAt,
			iap_latest_event_at: new Date(),
		},
	});
}

/**
 * UNCANCELLATION — cancellation was reverted.
 */
export async function clearCancellation(userId: string): Promise<void> {
	const prisma = getPrisma();
	await prisma.userAccount.update({
		where: {id: userId},
		data: {
			iap_cancellation_at: null,
			iap_latest_event_at: new Date(),
		},
	});
}

/**
 * BILLING_ISSUE — card declined, in grace period. Access continues.
 */
export async function markBillingIssue(userId: string, issueAt: Date): Promise<void> {
	const prisma = getPrisma();
	await prisma.userAccount.update({
		where: {id: userId},
		data: {
			iap_billing_issue_at: issueAt,
			iap_latest_event_at: new Date(),
		},
	});
}

/**
 * SUBSCRIPTION_PAUSED (Android only) — while paused, is_pro=false.
 */
export async function pauseSubscription(userId: string, pausedUntil: Date): Promise<void> {
	const prisma = getPrisma();
	await prisma.userAccount.update({
		where: {id: userId},
		data: {
			is_pro: false,
			iap_paused_until: pausedUntil,
			iap_latest_event_at: new Date(),
		},
	});
}

/**
 * Records user's RevenueCat app_user_id (during login).
 * If already recorded, no-op.
 */
export async function linkRevenueCatUserId(userId: string): Promise<void> {
	const prisma = getPrisma();
	const user = await prisma.userAccount.findUnique({where: {id: userId}, select: {revenuecat_user_id: true}});
	if (user?.revenuecat_user_id === userId) return;
	await prisma.userAccount.update({
		where: {id: userId},
		data: {revenuecat_user_id: userId},
	});
}

/** Removes a customer from RevenueCat when their account is deleted. Throws on failure. */
export async function deleteRevenueCatCustomer(rcUserId: string): Promise<void> {
	const secretKey = process.env.REVENUECAT_SECRET_KEY;
	if (!secretKey) {
		throw new Error('REVENUECAT_SECRET_KEY env var missing');
	}

	const response = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(rcUserId)}`, {
		method: 'DELETE',
		headers: {Authorization: `Bearer ${secretKey}`},
	});
	if (!response.ok) {
		throw new Error(`RevenueCat API error ${response.status}`);
	}
}

/**
 * Fetches entitlement status from RevenueCat REST API + updates DB via applyIapPurchase.
 * Called from restore, manual sync, TRANSFER webhook event, and identify race fallbacks.
 *
 * If revenuecat_user_id is empty in DB, fall back to userId — if Purchases.logIn(userId)
 * was aliased, RC subscriber record can be found by userId.
 *
 * `refundedProductId`: a product just refunded, never granted again from here.
 */
export async function syncEntitlementFromRevenueCat(
	userId: string,
	refundedProductId: string | null = null
): Promise<{synced: boolean; isPro: boolean}> {
	const prisma = getPrisma();
	const user = await prisma.userAccount.findUnique({
		where: {id: userId},
		select: {revenuecat_user_id: true},
	});
	if (!user) return {synced: false, isPro: false};

	const rcUserId = user.revenuecat_user_id || userId;

	const secretKey = process.env.REVENUECAT_SECRET_KEY;
	if (!secretKey) {
		logger.error('[IAP-Sync] REVENUECAT_SECRET_KEY env var missing');
		return {synced: false, isPro: false};
	}

	let rcData: any;
	try {
		const response = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(rcUserId)}`, {
			headers: {
				Authorization: `Bearer ${secretKey}`,
				'Content-Type': 'application/json',
			},
		});
		if (!response.ok) {
			logger.warn('[IAP-Sync] RevenueCat API error', {status: response.status, userId});
			return {synced: false, isPro: false};
		}
		rcData = await response.json();
	} catch (err) {
		logger.error('[IAP-Sync] RevenueCat API request failed', {err, userId});
		return {synced: false, isPro: false};
	}

	const proEnt = rcData?.subscriber?.entitlements?.pro;
	const now = new Date();
	const isActive = !!proEnt && (proEnt.expires_date === null || new Date(proEnt.expires_date) > now);

	if (!isActive) {
		return {synced: true, isPro: false};
	}

	const productId: string = proEnt.product_identifier || '';
	if (refundedProductId && baseProductId(productId) === baseProductId(refundedProductId)) {
		return {synced: true, isPro: false};
	}

	// `store` field is NOT in entitlement — it's in subscriptions[productId].store or
	// non_subscriptions[productId][last].store (RC REST API format).
	const subscriptions = rcData?.subscriber?.subscriptions || {};
	const nonSubs = rcData?.subscriber?.non_subscriptions || {};
	const sub = productId ? subscriptions[productId] : null;
	const nonSubArr = productId ? nonSubs[productId] : null;
	const lastNonSub = Array.isArray(nonSubArr) && nonSubArr.length > 0 ? nonSubArr[nonSubArr.length - 1] : null;
	const storeRaw: string = (sub?.store || lastNonSub?.store || '').toLowerCase();

	let platform: IapPlatform | null = null;
	if (storeRaw === 'app_store' || storeRaw === 'mac_app_store') platform = 'ios';
	else if (storeRaw === 'play_store') platform = 'android';

	if (!platform) {
		// Last resort: if user has existing iap_platform field, use it as fallback
		const existing = await prisma.userAccount.findUnique({
			where: {id: userId},
			select: {iap_platform: true},
		});
		if (existing?.iap_platform === 'ios' || existing?.iap_platform === 'android') {
			platform = existing.iap_platform;
		} else {
			logger.warn('[IAP-Sync] Unknown store, skipped', {userId, storeRaw, productId});
			return {synced: true, isPro: false};
		}
	}

	if (!user.revenuecat_user_id) {
		await prisma.userAccount.update({
			where: {id: userId},
			data: {revenuecat_user_id: userId},
		});
	}

	await applyIapPurchase(
		{
			userId,
			platform,
			productId,
			originalTxId: null,
			expiresAt: proEnt.expires_date ? new Date(proEnt.expires_date) : null,
			eventAt: now,
		},
		'silent',
	);

	logger.info('[IAP-Sync] Pro synchronized', {userId, platform, productId});
	return {synced: true, isPro: true};
}
