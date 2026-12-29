import {Request, Response} from 'express';
import {timingSafeEqual} from 'crypto';
import {logger} from '../services/logger';
import {
	applyIapPurchase,
	revokeIapPro,
	markCancellation,
	clearCancellation,
	markBillingIssue,
	pauseSubscription,
	isEventProcessed,
	markEventProcessed,
	syncEntitlementFromRevenueCat,
	planFromProductId,
	recordStorePayment,
	IapPlatform,
} from '../models/iap';
import {notifyAdminsOfProCancellation} from '../services/admin_notification';
import {askWhyTheyLeft} from '../services/cancel_question';
import {isPlanChange, thankForPro} from '../services/pro_thanks';
import {getPrisma} from '../database';
import {MoneyEvent, paymentFromEvent} from '../util/store_revenue';

interface RCEvent extends MoneyEvent {
	id: string;
	app_user_id: string;
	original_app_user_id?: string;
	expiration_at_ms?: number | null;
	original_transaction_id?: string;
	entitlement_ids?: string[];
	cancel_reason?: string;
	expiration_reason?: string;
}

interface RCWebhookBody {
	event: RCEvent;
	api_version?: string;
}

// Constant-time secret comparison — avoids leaking the webhook secret via response
// timing. Length-equality is checked first because timingSafeEqual throws on length mismatch.
function secretsMatch(provided: string, expected: string): boolean {
	const a = Buffer.from(provided);
	const b = Buffer.from(expected);
	if (a.length !== b.length) {
		return false;
	}
	return timingSafeEqual(a, b);
}

function getPlatform(store?: string): IapPlatform | null {
	if (store === 'APP_STORE' || store === 'MAC_APP_STORE') return 'ios';
	if (store === 'PLAY_STORE') return 'android';
	return null;
}

function toDate(ms?: number | null): Date | null {
	if (!ms) return null;
	return new Date(ms);
}

/**
 * RevenueCat has no refund event: a refund is a CANCELLATION (or an EXPIRATION) with the
 * reason CUSTOMER_SUPPORT, which it uses for nothing else, and a negative price.
 */
function isRefund(event: RCEvent): boolean {
	const reason = event.type === 'EXPIRATION' ? event.expiration_reason : event.cancel_reason;
	return reason === 'CUSTOMER_SUPPORT' || (event.type === 'CANCELLATION' && event.price < 0);
}

/** The store product the member had before this event. */
async function heldProduct(userId: string): Promise<string | null> {
	const member = await getPrisma().userAccount.findUnique({where: {id: userId}, select: {iap_product_id: true}});
	return member?.iap_product_id ?? null;
}

/**
 * RevenueCat webhook endpoint: POST /api/iap/revenuecat-webhook
 * Auth: `Authorization: Bearer <REVENUECAT_WEBHOOK_SECRET>`
 */
export async function revenueCatWebhookHandler(req: Request, res: Response): Promise<void> {
	const expectedSecret = process.env.REVENUECAT_WEBHOOK_SECRET;
	const authHeader = req.headers.authorization || '';
	const providedSecret = authHeader.replace(/^Bearer\s+/i, '').trim();

	if (!expectedSecret || !secretsMatch(providedSecret, expectedSecret)) {
		logger.warn('[RC-Webhook] Unauthorized webhook attempt');
		res.status(401).json({error: 'unauthorized'});
		return;
	}

	const body = req.body as RCWebhookBody;
	const event = body?.event;
	if (!event?.id || !event?.type || !event?.app_user_id) {
		logger.warn('[RC-Webhook] Invalid payload', {body});
		res.status(400).json({error: 'invalid_payload'});
		return;
	}

	// Idempotency check
	if (await isEventProcessed(event.id)) {
		logger.info('[RC-Webhook] Duplicate event, skipping', {eventId: event.id, type: event.type});
		res.status(200).json({status: 'duplicate'});
		return;
	}

	const userId = event.app_user_id;
	const platform = getPlatform(event.store);
	const productId = event.product_id || null;
	const originalTxId = event.original_transaction_id || null;
	const expiresAt = toDate(event.expiration_at_ms);
	const eventAt = toDate(event.purchased_at_ms) || new Date();
	const purchase = {productId, originalTxId, purchasedAt: eventAt};

	// Bookkeeping for the admin dashboard: a failure here must not hold back paid Pro.
	try {
		const payment = paymentFromEvent(event);
		if (payment) await recordStorePayment(event.id, userId, payment);
	} catch (err) {
		logger.error('[RC-Webhook] Store payment could not be recorded', {err, eventId: event.id, type: event.type});
	}

	try {
		switch (event.type) {
			case 'INITIAL_PURCHASE':
			case 'RENEWAL':
			case 'PRODUCT_CHANGE': {
				if (!platform || !productId) {
					logger.warn('[RC-Webhook] Missing platform/product', {event});
					break;
				}
				const pushKind = event.type === 'INITIAL_PURCHASE'
					? 'initial'
					: event.type === 'PRODUCT_CHANGE'
						? 'change'   // upgrade/downgrade
						: 'silent';   // RENEWAL — silent, automatic renewal
				const held = event.type === 'INITIAL_PURCHASE' ? await heldProduct(userId) : null;
				await applyIapPurchase(
					{
						userId,
						platform,
						productId,
						originalTxId,
						expiresAt,
						eventAt,
					},
					pushKind
				);
				if (
					event.type === 'INITIAL_PURCHASE' &&
					event.environment === 'PRODUCTION' &&
					!isPlanChange(held, productId)
				) {
					void thankForPro(userId);
				}
				break;
			}
			case 'NON_RENEWING_PURCHASE': {
				// Lifetime purchase — expires_at is null
				if (!platform || !productId) break;
				await applyIapPurchase(
					{
						userId,
						platform,
						productId,
						originalTxId,
						expiresAt: null,
						eventAt,
					},
					'initial'
				);
				if (event.environment === 'PRODUCTION') void thankForPro(userId);
				break;
			}
			case 'CANCELLATION': {
				if (isRefund(event)) {
					await revokeIapPro(userId, purchase, 'refund');
				} else {
					// User cancelled but period continues
					await markCancellation(userId, eventAt);
				}
				// Notify admin (for manual follow-up/outreach). Notification error should not break event processing.
				try {
					await notifyAdminsOfProCancellation(userId, planFromProductId(productId).tier, platform ?? undefined);
				} catch (notifyErr) {
					logger.error('[RC-Webhook] Admin cancellation notification could not be sent', {notifyErr, userId});
				}
				// Only the member's own choice: a declined card is a CANCELLATION too.
				if (event.cancel_reason === 'UNSUBSCRIBE' && !isRefund(event) && event.environment === 'PRODUCTION') {
					void askWhyTheyLeft(userId);
				}
				break;
			}
			case 'UNCANCELLATION': {
				await clearCancellation(userId);
				break;
			}
			case 'EXPIRATION': {
				await revokeIapPro(userId, purchase, isRefund(event) ? 'refund' : 'expiration');
				break;
			}
			case 'BILLING_ISSUE': {
				await markBillingIssue(userId, eventAt);
				break;
			}
			case 'SUBSCRIPTION_PAUSED': {
				const pausedUntil = expiresAt || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
				await pauseSubscription(userId, pausedUntil);
				break;
			}
			case 'REFUND_REVERSED': {
				// App Store only: Apple took the refund back, so the purchase counts again.
				const {synced} = await syncEntitlementFromRevenueCat(userId);
				if (!synced) throw new Error('RevenueCat sync failed after a reversed refund');
				break;
			}
			case 'TRANSFER': {
				// Triggered when anonymous ID is aliased to real user.id
				// (when logIn(user.id) is called after user makes a purchase).
				// Event payload has no product/expiration — fetch status via REST API.
				logger.info('[RC-Webhook] TRANSFER event', {userId, originalTxId});
				await syncEntitlementFromRevenueCat(userId);
				break;
			}
			case 'TEST': {
				logger.info('[RC-Webhook] Test event received');
				break;
			}
			default: {
				logger.info('[RC-Webhook] Unhandled event type', {type: event.type, id: event.id});
				break;
			}
		}

		await markEventProcessed(event.id);
		res.status(200).json({status: 'ok'});
	} catch (err) {
		logger.error('[RC-Webhook] Handler error', {err, eventId: event.id, type: event.type});
		// Return 5xx so RevenueCat retries
		res.status(500).json({error: 'internal_error'});
	}
}
