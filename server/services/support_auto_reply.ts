import {getPrisma} from '../database';
import {getSiteConfig} from '../models/site_config';
import {createI18nInstance} from '../i18n_server';
import {matchSupportedLanguage} from '../../shared/i18n_language';
import {logger} from './logger';

/**
 * Posts the "we got your ticket" message the moment a ticket is opened, in the language the
 * member uses the app in (settings.locale, which the client keeps equal to the app's
 * language). Support is answered by hand and sometimes hours later; this tells the member
 * the ticket arrived and where the answer will show up.
 *
 * Sent as the admin who sends the welcome message (else the oldest admin), marked `auto` so
 * the admin list still shows the ticket as awaiting a reply. No notification: the member is
 * looking at the ticket they just sent. Never throws: a missing reply must not fail the ticket.
 */
export async function postSupportAutoReply(ticketId: string, author: {id: string; admin?: boolean}): Promise<void> {
	try {
		// An admin's own ticket is a test or a note to self; answering it as himself is noise.
		if (author.admin) return;

		const prisma = getPrisma();
		const sender = await pickSender();
		if (!sender) return;

		const settings = await prisma.setting.findUnique({where: {user_id: author.id}, select: {locale: true}});
		const i18n = createI18nInstance(matchSupportedLanguage(settings?.locale) || 'en');

		await prisma.supportTicketMessage.create({
			data: {
				ticket_id: ticketId,
				sender_id: sender,
				body: i18n.t('support.auto_reply'),
				is_admin: true,
				auto: true,
			},
		});
		// The member has seen it as it appears under their ticket; it is not a new reply.
		await prisma.supportTicket.update({where: {id: ticketId}, data: {user_read_at: new Date()}});
	} catch (e) {
		logger.error('[SupportTicket] Auto reply failed', {ticketId, error: (e as any)?.message});
	}
}

/** The admin automatic messages go out from: the welcome sender, else the oldest admin. */
export async function pickSender(): Promise<string | null> {
	const prisma = getPrisma();
	const config = await getSiteConfig();
	if (config.welcome_sender_id) {
		const welcomeSender = await prisma.userAccount.findUnique({
			where: {id: config.welcome_sender_id},
			select: {admin: true},
		});
		if (welcomeSender?.admin) return config.welcome_sender_id;
	}
	const oldestAdmin = await prisma.userAccount.findFirst({
		where: {admin: true},
		orderBy: {created_at: 'asc'},
		select: {id: true},
	});
	return oldestAdmin?.id ?? null;
}
