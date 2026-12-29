import {DmPolicy} from '@prisma/client';
import {getPrisma} from '../database';
import {publicUserInclude} from './user_account';

export const MESSAGE_PAGE_SIZE = 30;
export const CONVERSATION_PAGE_SIZE = 25;
export const MAX_MESSAGE_LENGTH = 4000;

/**
 * How many messages travel with a report.
 *
 * Enough for a moderator to judge context, few enough that reporting is not a way to
 * hand over an entire conversation history. WhatsApp uses the same order of magnitude.
 */
export const REPORT_SNAPSHOT_SIZE = 5;
export const MAX_REPORT_REASON_LENGTH = 500;

export interface DmGateResult {
	allowed: boolean;
	/** False when the recipient's policy sends first contact to the request box. */
	autoAccepted: boolean;
	reason?: 'blocked' | 'policy_nobody' | 'self';
}

/**
 * The shape a message leaves this module in. Shared by every path that returns one
 * (list, create, edit) so a message renders identically whether it came from the
 * initial query or over the socket.
 */
const messageInclude = {
	sender: publicUserInclude,
	// The notes on a solve are its owner's, not the reader's.
	solve: {omit: {notes: true}},
	reactions: {select: {user_id: true, emoji: true}},
	// One level only. A reply to a reply shows the line it answers, not the whole
	// chain, which is what every messenger does and what keeps this query flat.
	reply_to: {
		select: {
			id: true,
			sender_id: true,
			body: true,
			deleted_at: true,
			solve_id: true,
			gif_id: true,
			sender: {select: {username: true}},
		},
	},
};

/**
 * The reactions a message may carry.
 *
 * A fixed set, validated on the server. Letting people store arbitrary unicode would
 * mean rendering whatever anyone sends, which is a moderation problem with no upside:
 * six emojis cover what reactions are for.
 */
export const ALLOWED_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/**
 * Sets, replaces or clears one person's reaction to a message.
 *
 * Passing the emoji already on the message removes it, so the same tap toggles. That
 * is the behaviour the UI implies: the emoji you picked is highlighted, and pressing a
 * highlighted thing turns it off.
 */
export async function setMessageReaction(messageId: string, userId: string, emoji: string | null) {
	const existing = await getPrisma().messageReaction.findUnique({
		where: {message_id_user_id: {message_id: messageId, user_id: userId}},
		select: {emoji: true},
	});

	if (!emoji || existing?.emoji === emoji) {
		if (existing) {
			await getPrisma().messageReaction.delete({
				where: {message_id_user_id: {message_id: messageId, user_id: userId}},
			});
		}
		return;
	}

	await getPrisma().messageReaction.upsert({
		where: {message_id_user_id: {message_id: messageId, user_id: userId}},
		update: {emoji},
		create: {message_id: messageId, user_id: userId, emoji},
	});
}

/** Every reaction on a message, for rebroadcasting after a change. */
export async function reactionsFor(messageId: string) {
	return getPrisma().messageReaction.findMany({
		where: {message_id: messageId},
		select: {user_id: true, emoji: true},
	});
}

export function conversationInclude(viewerId: string) {
	return {
		participants: {
			include: {user: publicUserInclude},
		},
		messages: {
			where: {deleted_at: null},
			orderBy: {created_at: 'desc' as const},
			take: 1,
		},
	};
}

/** Blocks are symmetric for delivery: either direction closes the channel. */
export async function isBlockedBetween(userA: string, userB: string): Promise<boolean> {
	const block = await getPrisma().userBlock.findFirst({
		where: {
			OR: [
				{blocker_id: userA, blocked_id: userB},
				{blocker_id: userB, blocked_id: userA},
			],
		},
		select: {id: true},
	});

	return Boolean(block);
}

/**
 * Admins among `userIds`. The team reads every member's read, typing and online state
 * that the member shares, whatever the admin's own switches say (owner, 2026-12-09):
 * reciprocity protects members from each other, not from the support side. Read state is
 * shown to admins even when the member switched it off (owner, 2026-12-10); typing and
 * online still follow the member's switch.
 */
export async function adminsAmong(userIds: string[]): Promise<Set<string>> {
	if (userIds.length === 0) return new Set();
	const rows = await getPrisma().userAccount.findMany({
		where: {id: {in: userIds}, admin: true},
		select: {id: true},
	});
	return new Set(rows.map((r) => r.id));
}

export async function getSocialPreference(userId: string) {
	const existing = await getPrisma().socialPreference.findUnique({where: {user_id: userId}});
	if (existing) {
		return existing;
	}

	// Lazily created so every account behaves as if it already had defaults.
	return getPrisma().socialPreference.create({data: {user_id: userId}});
}

/**
 * Decides whether `senderId` may open a conversation with `recipientId`, and whether
 * it lands in the inbox or the request box.
 *
 * An existing accepted conversation bypasses the policy: once someone has replied to
 * you, tightening their policy later should not strand the thread you both use.
 */
export async function checkDmGate(senderId: string, recipientId: string): Promise<DmGateResult> {
	if (senderId === recipientId) {
		return {allowed: false, autoAccepted: false, reason: 'self'};
	}

	if (await isBlockedBetween(senderId, recipientId)) {
		return {allowed: false, autoAccepted: false, reason: 'blocked'};
	}

	const prefs = await getSocialPreference(recipientId);

	if (prefs.dm_policy === DmPolicy.NOBODY) {
		return {allowed: false, autoAccepted: false, reason: 'policy_nobody'};
	}

	return {
		allowed: true,
		autoAccepted: prefs.dm_policy === DmPolicy.EVERYONE,
	};
}

/** The one-to-one conversation between two users, if it already exists. */
export async function findDirectConversation(userA: string, userB: string) {
	return getPrisma().conversation.findFirst({
		where: {
			AND: [
				{participants: {some: {user_id: userA}}},
				{participants: {some: {user_id: userB}}},
			],
		},
		include: {participants: true},
	});
}

export async function createDirectConversation(senderId: string, recipientId: string, autoAccepted: boolean) {
	const now = new Date();

	return getPrisma().conversation.create({
		data: {
			last_message_at: now,
			participants: {
				create: [
					// The opener has by definition accepted the thread.
					{user_id: senderId, accepted_at: now, last_read_at: now},
					{user_id: recipientId, accepted_at: autoAccepted ? now : null},
				],
			},
		},
		include: {participants: true},
	});
}

/**
 * The one-to-one thread an admin writes into, opened or reused.
 *
 * An admin's message skips the recipient's dm_policy and the request box: it lands in
 * the inbox as an accepted conversation, so a member who chose "nobody" or "people I
 * know" still sees what the team sends them. Blocks are the caller's to check, and they
 * still win: someone who blocked the account has said so explicitly.
 */
export async function openAdminConversation(adminId: string, recipientId: string): Promise<string> {
	const existing = await findDirectConversation(adminId, recipientId);
	if (!existing) {
		const created = await createDirectConversation(adminId, recipientId, true);
		return created.id;
	}

	// A thread that is still sitting in their request box (opened before this rule, or
	// by the member writing first) is moved into the inbox the same way.
	await acceptForEveryone(existing.id);
	return existing.id;
}

/** Marks every participant who has not accepted the thread yet as accepted. */
export async function acceptForEveryone(conversationId: string) {
	return getPrisma().conversationParticipant.updateMany({
		where: {conversation_id: conversationId, accepted_at: null},
		data: {accepted_at: new Date()},
	});
}

export async function getParticipant(conversationId: string, userId: string) {
	return getPrisma().conversationParticipant.findUnique({
		where: {conversation_id_user_id: {conversation_id: conversationId, user_id: userId}},
	});
}

/**
 * Writes the message and moves every counter that depends on it in one transaction,
 * so an inbox badge can never disagree with the thread it points at.
 */
export async function insertMessage(params: {
	conversationId: string;
	senderId: string;
	body: string;
	solveId?: string | null;
	replyToId?: string | null;
	gif?: {provider: string; id: string} | null;
	/** See Message.kind in schema.prisma. Omitted for everything a person typed. */
	kind?: string | null;
}) {
	const {conversationId, senderId, body, solveId, replyToId, gif, kind} = params;
	const now = new Date();

	const [message] = await getPrisma().$transaction([
		getPrisma().message.create({
			data: {
				conversation_id: conversationId,
				sender_id: senderId,
				body,
				solve_id: solveId || null,
				reply_to_id: replyToId || null,
				gif_provider: gif?.provider || null,
				gif_id: gif?.id || null,
				kind: kind || null,
			},
			include: messageInclude,
		}),
		getPrisma().conversation.update({
			where: {id: conversationId},
			data: {last_message_at: now},
		}),
		// Everyone except the sender gains an unread. The sender's own row is marked
		// read instead, otherwise their thread shows up bold to themselves.
		getPrisma().conversationParticipant.updateMany({
			where: {conversation_id: conversationId, user_id: {not: senderId}},
			data: {unread_count: {increment: 1}, archived: false},
		}),
		// The sender is un-archived as well: writing into a thread you had swiped away
		// puts it back in your own inbox, otherwise the message you just sent is
		// nowhere to be found on your side.
		getPrisma().conversationParticipant.updateMany({
			where: {conversation_id: conversationId, user_id: senderId},
			data: {last_read_at: now, unread_count: 0, archived: false},
		}),
	]);

	return message;
}

/**
 * Whether the sender has already used up their single message into a request box.
 *
 * A stranger gets exactly one message until the other person accepts, the way
 * Instagram does it. Without the limit the request box protects nobody: a stranger
 * could still write forty lines into it, and the recipient would have to read them to
 * decide whether to accept.
 *
 * Note what does not count as a request: a conversation the recipient has accepted, and
 * one opened by someone whose policy is EVERYONE, because they have deliberately asked
 * for messages to arrive without a request step.
 */
export async function requestQuotaUsed(conversationId: string, senderId: string): Promise<boolean> {
	const others = await getPrisma().conversationParticipant.findMany({
		where: {conversation_id: conversationId, user_id: {not: senderId}},
		select: {user_id: true, accepted_at: true},
	});

	// Everyone on the other side has accepted, so this is an ordinary conversation.
	if (others.length === 0 || others.every((o) => o.accepted_at)) {
		return false;
	}

	// Unsent messages do not restore the quota: withdrawing the first line and writing
	// another one would be an unlimited channel with extra steps.
	const alreadySent = await getPrisma().message.count({
		where: {conversation_id: conversationId, sender_id: senderId},
	});

	return alreadySent > 0;
}

/**
 * Whether an admin in this thread deleted it and has not written in it since (owner,
 * 2026-12-10: gifted members kept writing after the chat was deleted). The member
 * still reads the thread but cannot write and is pointed to support instead. Derived
 * from the admin's cleared_at rather than stored, so threads deleted before this rule
 * are closed too, and the admin's next message opens it again by itself.
 */
export async function closedByAdmin(conversationId: string, userId: string): Promise<boolean> {
	const cleared = await getPrisma().conversationParticipant.findMany({
		where: {conversation_id: conversationId, user_id: {not: userId}, cleared_at: {not: null}, user: {admin: true}},
		select: {user_id: true, cleared_at: true},
	});

	for (const admin of cleared) {
		const writtenSince = await getPrisma().message.count({
			where: {conversation_id: conversationId, sender_id: admin.user_id, created_at: {gt: admin.cleared_at}},
		});
		if (writtenSince === 0) return true;
	}

	return false;
}

/** Replying is the accept action: no separate "accept request" button. */
export async function acceptConversation(conversationId: string, userId: string) {
	return getPrisma().conversationParticipant.updateMany({
		where: {conversation_id: conversationId, user_id: userId, accepted_at: null},
		data: {accepted_at: new Date()},
	});
}

/**
 * "Unsend": the sender withdraws one of their own messages.
 *
 * The row survives so the other side's unread counter and the thread ordering stay
 * consistent, but the body is wiped rather than merely flagged. A message the user
 * asked to take back must not sit in the database as readable text.
 */
export async function unsendMessage(messageId: string, userId: string) {
	const result = await getPrisma().message.updateMany({
		where: {id: messageId, sender_id: userId, deleted_at: null},
		data: {deleted_at: new Date(), body: '', solve_id: null, gif_provider: null, gif_id: null},
	});

	return result.count > 0;
}

/**
 * How long after sending a message may still be edited.
 *
 * The same fifteen minutes WhatsApp allows, and for the same reason: long enough to
 * fix a typo or a wrong word, short enough that nobody can quietly rewrite a
 * conversation somebody already acted on. An unbounded window would turn every old
 * message into something the sender can still change under the reader's feet.
 */
export const EDIT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Flat rather than a discriminated union on purpose: this project compiles with
 * strictNullChecks off, where TypeScript will not narrow `{ok: true} | {ok: false}`
 * and every caller ends up casting. A null `message` is the refusal.
 */
export interface EditResult {
	message: any | null;
	reason?: 'not_found' | 'too_late' | 'deleted';
}

/**
 * Rewrites the text of one's own message.
 *
 * Deliberately narrow. Only `body` moves: an attached solve stays exactly what the
 * reader saw, because swapping it would be sharing a different thing under a message
 * they already read. `edited_at` is set once and never cleared, so the label cannot be
 * shaken off by editing back to the original text.
 */
export async function editMessage(messageId: string, userId: string, body: string): Promise<EditResult> {
	const existing = await getPrisma().message.findFirst({
		where: {id: messageId, sender_id: userId},
		select: {id: true, deleted_at: true, created_at: true, solve_id: true, gif_id: true},
	});

	// A GIF message has no text to correct, and turning it into a captioned one after
	// the fact would be the same "different thing under a message they already read".
	if (!existing || existing.gif_id) {
		return {message: null, reason: 'not_found'};
	}
	if (existing.deleted_at) {
		return {message: null, reason: 'deleted'};
	}
	if (Date.now() - new Date(existing.created_at).getTime() > EDIT_WINDOW_MS) {
		return {message: null, reason: 'too_late'};
	}

	const message = await getPrisma().message.update({
		where: {id: messageId},
		data: {body, edited_at: new Date()},
		include: messageInclude,
	});

	return {message};
}

/**
 * "Delete chat", one-sided. Hides everything up to now from this participant only and
 * drops the thread out of their inbox; the other person keeps their full copy.
 */
export async function clearConversation(conversationId: string, userId: string) {
	const result = await getPrisma().conversationParticipant.updateMany({
		where: {conversation_id: conversationId, user_id: userId},
		data: {
			cleared_at: new Date(),
			archived: true,
			unread_count: 0,
		},
	});

	return result.count > 0;
}

/**
 * Files a report and freezes the evidence with it.
 *
 * The snapshot is what makes moderation possible without a mailbox-reading admin
 * screen: a moderator can only ever see the handful of messages the reporter chose to
 * attach, exactly as they looked when the report was filed. Nothing later, nothing
 * earlier, and nothing from any other thread.
 *
 * Returns null when the reporter already has an open report on this conversation, so
 * repeatedly tapping report cannot flood the queue.
 */
export async function createMessageReport(params: {
	conversationId: string;
	reporterId: string;
	reason: string;
	clearedAt?: Date | null;
}) {
	const {conversationId, reporterId, reason, clearedAt} = params;

	const existing = await getPrisma().messageReport.findFirst({
		where: {conversation_id: conversationId, reporter_id: reporterId, status: 'OPEN'},
		select: {id: true},
	});
	if (existing) {
		return null;
	}

	const other = await getPrisma().conversationParticipant.findFirst({
		where: {conversation_id: conversationId, user_id: {not: reporterId}},
		select: {user_id: true},
	});
	if (!other) {
		return null;
	}

	const recent = await listMessages(conversationId, null, clearedAt);
	const snapshot = recent
		.slice(0, REPORT_SNAPSHOT_SIZE)
		.reverse()
		.map((m: any) => ({
			id: m.id,
			sender_id: m.sender_id,
			sender_username: m.sender?.username ?? null,
			body: m.body,
			has_solve: Boolean(m.solve_id),
			// The id, not a URL: a moderator's screen resolves it the same way a reader's
			// does, and nothing of KLIPY's is stored in the evidence row.
			gif_provider: m.gif_provider ?? null,
			gif_id: m.gif_id ?? null,
			created_at: m.created_at.toISOString(),
		}));

	return getPrisma().messageReport.create({
		data: {
			conversation_id: conversationId,
			reporter_id: reporterId,
			reported_id: other.user_id,
			reason: reason.slice(0, MAX_REPORT_REASON_LENGTH),
			snapshot,
		},
	});
}

export async function markConversationRead(conversationId: string, userId: string) {
	return getPrisma().conversationParticipant.updateMany({
		where: {conversation_id: conversationId, user_id: userId},
		data: {unread_count: 0, last_read_at: new Date()},
	});
}

export async function listConversations(userId: string, opts: {requests: boolean; page: number}) {
	const {requests, page} = opts;
	const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;

	return getPrisma().conversationParticipant.findMany({
		where: {
			user_id: userId,
			archived: false,
			accepted_at: requests ? null : {not: null},
		},
		orderBy: {conversation: {last_message_at: 'desc'}},
		skip: (safePage - 1) * CONVERSATION_PAGE_SIZE,
		take: CONVERSATION_PAGE_SIZE,
		include: {
			conversation: {include: conversationInclude(userId)},
		},
	});
}

/**
 * The number on the header badge.
 *
 * Muted conversations are left out. Their per-thread counter still moves, so the row
 * stays bold in the inbox and nothing is hidden; what mute removes is the part that
 * demands attention from every page of the app. A badge that keeps climbing for a
 * conversation you deliberately silenced is the same nagging with extra steps.
 */
export async function totalUnread(userId: string): Promise<number> {
	const rows = await getPrisma().conversationParticipant.aggregate({
		where: {user_id: userId, archived: false, accepted_at: {not: null}, muted: false},
		_sum: {unread_count: true},
	});

	return rows._sum.unread_count || 0;
}

/** Turns notifications for one conversation on or off, for this participant only. */
export async function setConversationMuted(conversationId: string, userId: string, muted: boolean) {
	const result = await getPrisma().conversationParticipant.updateMany({
		where: {conversation_id: conversationId, user_id: userId},
		data: {muted},
	});

	return result.count > 0;
}

/**
 * Newest-first page of a thread; `before` is the cursor's created_at.
 *
 * `clearedAt` is the viewer's own "delete chat" marker. It is applied per reader rather
 * than per thread, so clearing your copy never touches what the other side can see.
 */
export async function listMessages(conversationId: string, before?: Date | null, clearedAt?: Date | null) {
	// Both bounds land on created_at, so they have to be merged into one object.
	// Spreading them separately would silently drop whichever came first.
	const createdAt: {gt?: Date; lt?: Date} = {};
	if (clearedAt) createdAt.gt = clearedAt;
	if (before) createdAt.lt = before;

	return getPrisma().message.findMany({
		where: {
			conversation_id: conversationId,
			deleted_at: null,
			...(createdAt.gt || createdAt.lt ? {created_at: createdAt} : {}),
		},
		orderBy: {created_at: 'desc'},
		take: MESSAGE_PAGE_SIZE,
		// The shared shape, so a message looks the same whether it arrived from this
		// query or over the socket. Its own include used to be a second, shorter copy,
		// which meant quotes and reactions existed on newly sent messages and vanished
		// the moment the thread was reloaded.
		include: messageInclude,
	});
}
