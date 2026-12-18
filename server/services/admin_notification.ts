import {getPrisma} from '../database';
import {UserAccount, InternalUserAccount} from '../schemas/UserAccount.schema';
import AdminProPurchaseNotification from '../resources/notification_types/admin_pro_purchase';
import AdminProCancellationNotification from '../resources/notification_types/admin_pro_cancellation';
import AdminSupportTicketNotification from '../resources/notification_types/admin_support_ticket';
import AdminSupportTicketReplyNotification from '../resources/notification_types/admin_support_ticket_reply';
import SupportTicketReplyNotification from '../resources/notification_types/support_ticket_reply';
import {sendPushToUser} from './push';
import {getUserByIdWithSettings} from '../models/user_account';

export async function notifyAdminsOfProPurchase(
	buyer: InternalUserAccount,
	plan: 'monthly' | 'yearly' | 'lifetime' | 'unknown',
	platform: 'ios' | 'android'
): Promise<void> {
	const admins = await getPrisma().userAccount.findMany({
		where: {admin: true},
	});

	for (const admin of admins) {
		try {
			const notification = new AdminProPurchaseNotification(
				{user: admin as UserAccount, triggeringUser: buyer, sendEmail: false},
				plan,
				platform
			);
			await notification.send();
			await sendPushToUser(admin.id, 'ZKT Timer', notification.inAppMessage());
		} catch (error) {
			console.error(`[AdminNotification] Failed to notify admin ${admin.id} of Pro purchase:`, error);
		}
	}
}

export async function notifyAdminsOfProCancellation(
	userId: string,
	plan?: 'monthly' | 'yearly' | 'lifetime' | 'unknown',
	platform?: 'ios' | 'android'
): Promise<void> {
	const user = await getUserByIdWithSettings(userId);
	if (!user) {
		return;
	}

	const admins = await getPrisma().userAccount.findMany({
		where: {admin: true},
	});

	for (const admin of admins) {
		try {
			const notification = new AdminProCancellationNotification(
				{
					user: admin as UserAccount,
					triggeringUser: user,
					sendEmail: false,
				},
				plan,
				platform
			);
			await notification.send();
			await sendPushToUser(admin.id, 'ZKT Timer', notification.inAppMessage());
		} catch (error) {
			console.error(`[AdminNotification] Failed to notify admin ${admin.id} of Pro cancellation:`, error);
		}
	}
}

export async function notifyAdminsOfSupportTicket(
	sender: InternalUserAccount,
	ticketSubject: string,
	ticketId: string
): Promise<void> {
	const admins = await getPrisma().userAccount.findMany({
		where: {admin: true},
	});

	for (const admin of admins) {
		try {
			const notification = new AdminSupportTicketNotification(
				{user: admin as UserAccount, triggeringUser: sender, sendEmail: false},
				ticketSubject,
				ticketId
			);
			await notification.send();
			await sendPushToUser(admin.id, 'ZKT Timer', notification.inAppMessage());
		} catch (error) {
			console.error(`[AdminNotification] Failed to notify admin ${admin.id} of support ticket:`, error);
		}
	}
}

export async function notifyAdminsOfTicketReply(
	sender: InternalUserAccount,
	ticketSubject: string,
	ticketId: string
): Promise<void> {
	const admins = await getPrisma().userAccount.findMany({
		where: {admin: true},
	});

	for (const admin of admins) {
		try {
			const notification = new AdminSupportTicketReplyNotification(
				{user: admin as UserAccount, triggeringUser: sender, sendEmail: false},
				ticketSubject,
				ticketId
			);
			await notification.send();
			await sendPushToUser(admin.id, 'ZKT Timer', notification.inAppMessage());
		} catch (error) {
			console.error(`[AdminNotification] Failed to notify admin ${admin.id} of ticket reply:`, error);
		}
	}
}

export async function notifyUserOfTicketReply(
	user: InternalUserAccount,
	admin: InternalUserAccount,
	ticketSubject: string,
	ticketId: string
): Promise<void> {
	try {
		// No email (owner, 2026-12-14): in-app plus push is enough, and the monthly mail quota
		// is kept for verification and account security mails.
		// Locale read here, not from the caller's user row: that row does not carry settings.
		const settings = await getPrisma().setting.findUnique({
			where: {user_id: user.id},
			select: {locale: true},
		});
		const notification = new SupportTicketReplyNotification(
			{user: user as UserAccount, triggeringUser: admin, sendEmail: false},
			ticketSubject,
			ticketId,
			settings?.locale
		);
		await notification.send();
		await sendPushToUser(user.id, 'ZKT Timer', notification.inAppMessage());
	} catch (error) {
		console.error(`[SupportTicket] Failed to notify user ${user.id} of admin reply:`, error);
	}
}
