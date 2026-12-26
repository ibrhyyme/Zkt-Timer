import {getPrisma} from '../database';
import {getSiteConfig} from '../models/site_config';
import {insertMessage, isBlockedBetween, openAdminConversation} from '../models/messaging';
import {deliverMessage} from './dm_delivery';
import {pickSender} from './support_auto_reply';
import {createI18nInstance} from '../i18n_server';
import {logger} from './logger';

/**
 * Asks a member who switched their Pro renewal off why they left: one DM from the admin
 * who sends the automatic messages, in the member's language, once per person for life.
 * Members from Turkey are not asked: many of them know the sender in person.
 * Returns whether a message went out. Never throws.
 */
export async function askWhyTheyLeft(userId: string): Promise<boolean> {
	let claimed = false;
	try {
		const {messaging_enabled} = await getSiteConfig();
		const senderId = await pickSender();
		if (!messaging_enabled || !senderId || senderId === userId) return false;

		const [sender, member] = await Promise.all([
			getPrisma().userAccount.findUnique({where: {id: senderId}, select: {username: true}}),
			getPrisma().userAccount.findUnique({
				where: {id: userId},
				select: {
					is_pro: true,
					pro_expires_at: true,
					is_premium: true,
					cancel_asked_at: true,
					join_country: true,
					settings: {select: {locale: true}},
				},
			}),
		]);
		if (!member || member.cancel_asked_at) return false;
		// Someone who moved to lifetime cancels the old subscription, they are not leaving.
		if (member.is_premium || (member.is_pro && !member.pro_expires_at)) return false;
		// The country is missing or wrong for some signups (VPN), so the app language counts too.
		if (member.join_country === 'TR' || member.settings?.locale === 'tr') return false;
		if (await isBlockedBetween(senderId, userId)) return false;

		const claim = await getPrisma().userAccount.updateMany({
			where: {id: userId, cancel_asked_at: null},
			data: {cancel_asked_at: new Date()},
		});
		claimed = claim.count > 0;
		if (!claimed) return false;

		const conversationId = await openAdminConversation(senderId, userId);
		// The welcome thread is locked once its question is answered. This one wants an answer.
		await getPrisma().conversationParticipant.updateMany({
			where: {conversation_id: conversationId, user_id: userId, reply_locked: true},
			data: {reply_locked: false},
		});
		const message = await insertMessage({
			conversationId,
			senderId,
			body: createI18nInstance(member.settings?.locale || 'en').t('cancel_question.body') as string,
		});
		// The message is stored: from here on a failure must not free the claim.
		claimed = false;
		await deliverMessage({
			message,
			recipients: [{id: userId, accepted: true}],
			senderUsername: sender.username || 'ZKT Timer',
		});
		return true;
	} catch (e) {
		logger.warn('[CancelQuestion] send failed', {userId, error: (e as Error)?.message});
		if (claimed) {
			await getPrisma()
				.userAccount.update({where: {id: userId}, data: {cancel_asked_at: null}})
				.catch(() => undefined);
		}
		return false;
	}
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
