import {getPrisma} from '../database';
import {getSiteConfig} from '../models/site_config';
import {insertMessage, isBlockedBetween, openAdminConversation} from '../models/messaging';
import {deliverMessage} from './dm_delivery';
import {pickSender} from './support_auto_reply';
import {createI18nInstance} from '../i18n_server';
import {logger} from './logger';

interface AutomaticMessage {
	/** The column that says the member got this message. Doubles as the claim. */
	claim: 'cancel_asked_at' | 'pro_thanked_at';
	textKey: string;
}

/**
 * One DM from the admin who sends the automatic messages, in the member's language, once
 * per person for life. It invites a reply, so a locked welcome thread is opened again.
 * Returns whether a message went out. Never throws.
 */
export async function sendAutomaticMessage(userId: string, {claim, textKey}: AutomaticMessage): Promise<boolean> {
	let claimed = false;
	try {
		const {messaging_enabled} = await getSiteConfig();
		const senderId = await pickSender();
		if (!messaging_enabled || !senderId || senderId === userId) return false;

		const [sender, member] = await Promise.all([
			getPrisma().userAccount.findUnique({where: {id: senderId}, select: {username: true}}),
			getPrisma().userAccount.findUnique({
				where: {id: userId},
				select: {settings: {select: {locale: true}}},
			}),
		]);
		if (!member) return false;
		if (await isBlockedBetween(senderId, userId)) return false;

		const taken = await getPrisma().userAccount.updateMany({
			where: {id: userId, [claim]: null},
			data: {[claim]: new Date()},
		});
		claimed = taken.count > 0;
		if (!claimed) return false;

		const conversationId = await openAdminConversation(senderId, userId);
		// The welcome thread is locked once its question is answered. This one takes an answer.
		await getPrisma().conversationParticipant.updateMany({
			where: {conversation_id: conversationId, user_id: userId, reply_locked: true},
			data: {reply_locked: false},
		});
		const message = await insertMessage({
			conversationId,
			senderId,
			body: createI18nInstance(member.settings?.locale || 'en').t(textKey) as string,
		});
		// The message is stored: from here on a failure must not free the claim.
		claimed = false;
		await deliverMessage({
			message,
			recipients: [{id: userId, accepted: true}],
			senderUsername: sender?.username || 'ZKT Timer',
		});
		return true;
	} catch (e) {
		logger.warn('[AutomaticMessage] send failed', {userId, textKey, error: (e as Error)?.message});
		if (claimed) {
			await getPrisma()
				.userAccount.update({where: {id: userId}, data: {[claim]: null}})
				.catch(() => undefined);
		}
		return false;
	}
}
