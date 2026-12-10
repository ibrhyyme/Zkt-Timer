import {Field, InputType, Int, ObjectType, registerEnumType} from 'type-graphql';
import {PublicUserAccount} from './UserAccount.schema';
import {Solve} from './Solve.schema';

export enum DmPolicySchema {
	EVERYONE = 'EVERYONE',
	KNOWN = 'KNOWN',
	NOBODY = 'NOBODY',
}

registerEnumType(DmPolicySchema, {
	name: 'DmPolicy',
	description: 'Who may start a new conversation with this user',
});

/** One person's reaction. The emoji is always from the server's fixed set. */
@ObjectType()
export class MessageReaction {
	@Field()
	user_id: string;

	@Field()
	emoji: string;
}

@ObjectType()
export class ReplyPreviewSender {
	@Field({nullable: true})
	username?: string;
}

/**
 * The message a reply points at, reduced to what the quote draws.
 *
 * Not a full Message on purpose: a quote does not need the sender's avatar, badges or
 * attached solve, and returning them would pull a second user row per message.
 */
@ObjectType()
export class ReplyPreview {
	@Field()
	id: string;

	@Field()
	sender_id: string;

	@Field()
	body: string;

	/** Set when the quoted line was unsent; the quote then reads "message removed". */
	@Field({nullable: true})
	deleted_at?: Date;

	@Field({nullable: true})
	solve_id?: string;

	/** Set when the quoted line was a GIF; the quote then reads "GIF". */
	@Field({nullable: true})
	gif_id?: string;

	@Field(() => ReplyPreviewSender, {nullable: true})
	sender?: ReplyPreviewSender;
}

@ObjectType()
export class Message {
	@Field()
	id: string;

	@Field()
	conversation_id: string;

	@Field()
	sender_id: string;

	@Field()
	body: string;

	@Field(() => PublicUserAccount, {nullable: true})
	sender?: PublicUserAccount;

	/** Attached solve, if the sender shared one. */
	@Field(() => Solve, {nullable: true})
	solve?: Solve;

	/**
	 * A GIF attachment: the provider and its id, never a media URL. The reader's client
	 * resolves the id with the provider directly (see shared/gif.ts for why).
	 */
	@Field({nullable: true})
	gif_provider?: string;

	@Field({nullable: true})
	gif_id?: string;

	/** Null on typed messages; 'welcome' on the automatic welcome message (shared/welcome.ts). */
	@Field({nullable: true})
	kind?: string;

	/** Set once the sender changed the text. Null on everything untouched. */
	@Field({nullable: true})
	edited_at?: Date;

	@Field(() => [MessageReaction], {nullable: true})
	reactions?: MessageReaction[];

	@Field(() => ReplyPreview, {nullable: true})
	reply_to?: ReplyPreview;

	@Field()
	created_at: Date;
}

/**
 * A conversation as one side sees it. The other participant is resolved up front so
 * the client never has to work out which participant is "them".
 */
@ObjectType()
export class ConversationView {
	@Field()
	id: string;

	@Field(() => PublicUserAccount, {nullable: true})
	other_user?: PublicUserAccount;

	@Field(() => Message, {nullable: true})
	last_message?: Message;

	@Field(() => Int)
	unread_count: number;

	/** False while this thread is still in the viewer's request box. */
	@Field()
	accepted: boolean;

	/** Notifications silenced by this viewer. Never visible to the other side. */
	@Field()
	muted: boolean;

	@Field()
	last_message_at: Date;
}

@ObjectType()
export class ConversationList {
	@Field(() => [ConversationView])
	conversations: ConversationView[];

	@Field()
	more_results: boolean;
}

@ObjectType()
export class MessageList {
	@Field(() => [Message])
	messages: Message[];

	@Field()
	more_results: boolean;

	/**
	 * Whether the reader has accepted this conversation. Carried by the thread itself
	 * rather than read off the inbox list, because the inbox only holds whichever
	 * filter is showing and can be missing the thread that is open.
	 */
	@Field()
	accepted: boolean;

	/**
	 * True when the viewer has used their one message into a request box and cannot
	 * write again until the other person accepts. Sent so the composer can say so up
	 * front instead of letting someone type a paragraph into a refusal.
	 */
	@Field()
	awaiting_accept: boolean;

	/** Whether the viewer has this conversation muted. */
	@Field()
	muted: boolean;

	/** The viewer can read but not write (ConversationParticipant.reply_locked). */
	@Field({nullable: true})
	reply_locked?: boolean;

	/**
	 * Why it is locked when an admin deleted the thread (closedByAdmin): the composer
	 * points the member to support instead of the generic "can't reply" line.
	 */
	@Field({nullable: true})
	closed_by_admin?: boolean;

	/**
	 * When the other person last read this thread, so "Seen" survives a reload instead
	 * of waiting for the next live event. Null unless both sides share read receipts,
	 * the same rule the socket path applies, and null in a thread with more than one
	 * other person, where a single time would not say who read it.
	 */
	@Field({nullable: true})
	other_read_at?: Date;
}

@ObjectType()
export class InboxSummary {
	@Field(() => Int)
	unread_total: number;

	@Field(() => Int)
	request_count: number;
}

@ObjectType()
export class SocialPreference {
	@Field(() => DmPolicySchema)
	dm_policy: DmPolicySchema;

	@Field()
	searchable: boolean;

	@Field()
	dm_push: boolean;

	@Field()
	chat_bubbles: boolean;

	@Field()
	read_receipts: boolean;

	@Field()
	typing_indicator: boolean;

	@Field()
	online_status: boolean;
}

@InputType()
export class UpdateSocialPreferenceInput {
	@Field(() => DmPolicySchema, {nullable: true})
	dm_policy?: DmPolicySchema;

	@Field({nullable: true})
	searchable?: boolean;

	@Field({nullable: true})
	dm_push?: boolean;

	@Field({nullable: true})
	chat_bubbles?: boolean;

	@Field({nullable: true})
	read_receipts?: boolean;

	@Field({nullable: true})
	typing_indicator?: boolean;

	@Field({nullable: true})
	online_status?: boolean;
}

export enum ReportStatusSchema {
	OPEN = 'OPEN',
	ACTIONED = 'ACTIONED',
	DISMISSED = 'DISMISSED',
}

registerEnumType(ReportStatusSchema, {
	name: 'ReportStatus',
	description: 'Moderation state of a conversation report',
});

/** One frozen message inside a report's evidence snapshot. */
@ObjectType()
export class ReportSnapshotMessage {
	@Field()
	id: string;

	@Field()
	sender_id: string;

	@Field({nullable: true})
	sender_username?: string;

	@Field()
	body: string;

	@Field()
	has_solve: boolean;

	/** Null on snapshots filed before GIFs existed, and on every non-GIF line. */
	@Field({nullable: true})
	gif_provider?: string;

	@Field({nullable: true})
	gif_id?: string;

	@Field()
	created_at: string;
}

/**
 * Admin-only view of a report. Note what is absent: there is no conversation field and
 * no way to page further into the thread. A moderator sees the snapshot the reporter
 * attached and nothing else.
 */
@ObjectType()
export class MessageReportView {
	@Field()
	id: string;

	@Field(() => PublicUserAccount, {nullable: true})
	reporter?: PublicUserAccount;

	@Field(() => PublicUserAccount, {nullable: true})
	reported?: PublicUserAccount;

	@Field()
	reason: string;

	@Field(() => [ReportSnapshotMessage])
	snapshot: ReportSnapshotMessage[];

	@Field(() => ReportStatusSchema)
	status: ReportStatusSchema;

	@Field({nullable: true})
	moderator_note?: string;

	@Field({nullable: true})
	reviewed_at?: Date;

	@Field(() => PublicUserAccount, {nullable: true})
	reviewed_by?: PublicUserAccount;

	@Field()
	created_at: Date;
}

@ObjectType()
export class MessageReportList {
	@Field(() => [MessageReportView])
	reports: MessageReportView[];

	@Field(() => Int)
	open_count: number;

	@Field()
	more_results: boolean;
}

@ObjectType()
export class BlockedUser {
	@Field()
	id: string;

	@Field(() => PublicUserAccount, {nullable: true})
	user?: PublicUserAccount;

	@Field()
	created_at: Date;
}
