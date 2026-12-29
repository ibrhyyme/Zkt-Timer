import {getPrisma} from '../database';
import {sendAutomaticMessage} from './automatic_message';
import {logger} from './logger';

/**
 * Asks a member who switched their Pro renewal off why they left: one DM from the admin
 * who sends the automatic messages, in the member's language, once per person for life.
 * Members from Turkey are not asked: many of them know the sender in person.
 * Returns whether a message went out. Never throws.
 */
export async function askWhyTheyLeft(userId: string): Promise<boolean> {
	try {
		const member = await getPrisma().userAccount.findUnique({
			where: {id: userId},
			select: {
				is_pro: true,
				pro_expires_at: true,
				is_premium: true,
				join_country: true,
				settings: {select: {locale: true}},
			},
		});
		if (!member) return false;
		// Someone who moved to lifetime cancels the old subscription, they are not leaving.
		if (member.is_premium || (member.is_pro && !member.pro_expires_at)) return false;
		// The country is missing or wrong for some signups (VPN), so the app language counts too.
		if (member.join_country === 'TR' || member.settings?.locale === 'tr') return false;
	} catch (e) {
		logger.warn('[CancelQuestion] member could not be read', {userId, error: (e as Error)?.message});
		return false;
	}
	return sendAutomaticMessage(userId, {claim: 'cancel_asked_at', textKey: 'cancel_question.body'});
}

/**
 * The members who left before the question existed: renewal off, or no store plan any more
 * after having had one. Returns how many got the message.
 */
export async function askEveryoneWhoLeft(): Promise<number> {
	const left = await getPrisma().userAccount.findMany({
		where: {
			cancel_asked_at: null,
			// A refund or a declined card is not a cancellation, as far as the record still shows it.
			store_payments: {some: {}, none: {kind: 'refund'}},
			iap_billing_issue_at: null,
			OR: [{iap_cancellation_at: {not: null}}, {iap_product_id: null}],
		},
		select: {id: true},
	});
	let sent = 0;
	for (const {id} of left) {
		if (await askWhyTheyLeft(id)) sent += 1;
	}
	return sent;
}
