import {Prisma} from '@prisma/client';
import {GiftAccount} from '../util/pro_gift_rules';

/**
 * Reads a member's Pro/Premium state and holds the row until the transaction ends.
 * A gift and a promo code both compute "the later of the two end dates" from what
 * they read, so two of them running at once on one account would lose one result.
 */
export async function lockMembership(tx: Prisma.TransactionClient, userId: string): Promise<GiftAccount | null> {
	await tx.$queryRaw`SELECT id FROM "user_account" WHERE id = ${userId} FOR UPDATE`;
	return tx.userAccount.findUnique({
		where: {id: userId},
		select: {is_pro: true, pro_expires_at: true, is_premium: true, premium_expires_at: true, iap_product_id: true},
	});
}
