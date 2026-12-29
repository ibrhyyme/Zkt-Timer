import {sendAutomaticMessage} from './automatic_message';
import {baseProductId} from '../util/pro_membership';

/**
 * On Google Play a plan change arrives as INITIAL_PURCHASE too: the member already holds
 * another product then. The same product can be on record already, because the app's own
 * sync after the purchase may be faster than the webhook.
 */
export function isPlanChange(heldProductId: string | null | undefined, boughtProductId: string): boolean {
	return Boolean(heldProductId) && baseProductId(heldProductId) !== baseProductId(boughtProductId);
}

/**
 * Thanks a member for buying Pro and says where the features are listed: once per person
 * for life. Returns whether a message went out. Never throws.
 */
export function thankForPro(userId: string): Promise<boolean> {
	return sendAutomaticMessage(userId, {claim: 'pro_thanked_at', textKey: 'pro_thanks.body'});
}
