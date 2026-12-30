import { ObjectType, Field, InputType, Int } from 'type-graphql';

/** The admin who wrote it. A type of its own: a user type would make every other column selectable. */
@ObjectType()
export class AnnouncementAuthor {
	@Field()
	username: string;

	@Field({ nullable: true })
	avatarPath?: string; // Storage path of the profile picture
}

@ObjectType()
export class Announcement {
	@Field()
	id: string;

	@Field()
	title: string;

	@Field()
	content: string;

	@Field()
	category: string;  // FEATURE, BUGFIX, IMPORTANT, INFO

	@Field(() => Int)
	priority: number;

	@Field({ nullable: true })
	imageUrl?: string;

	@Field({ nullable: true })
	videoUrl?: string; // MP4; imageUrl is then its cover

	@Field()
	isDraft: boolean;

	@Field()
	createdAt: Date;

	@Field({ nullable: true })
	publishedAt?: Date;

	@Field()
	isActive: boolean;

	@Field()
	showInApp: boolean;  // False = notification only, no full-screen popup

	@Field(() => Int, { nullable: true })
	viewCount?: number;  // Computed field - total views

	@Field({ nullable: true })
	hasViewed?: boolean; // Has user viewed?

	@Field({ nullable: true })
	targetUrl?: string; // Page to open when notification is clicked: "/pro" or "https://..."

	@Field({ nullable: true })
	translations?: string; // JSON string: {"en": {"title":"...","content":"..."}, ...}

	@Field(() => Date, { nullable: true })
	pushSentAt?: Date; // When the push send finished (null = not sent)

	@Field(() => Int, { nullable: true })
	pushSuccessCount?: number; // Devices the push reached

	@Field(() => Int, { nullable: true })
	pushTargetCount?: number; // Total target tokens at send time

	@Field(() => AnnouncementAuthor, { nullable: true })
	author?: AnnouncementAuthor;
}

@ObjectType()
export class UnreadAnnouncementCount {
	@Field(() => Int)
	count: number;
}

@InputType()
export class CreateAnnouncementInput {
	@Field()
	title: string;

	@Field()
	content: string;

	@Field()
	category: string;

	@Field(() => Int, { defaultValue: 0 })
	priority: number;

	@Field({ nullable: true })
	imageUrl?: string;

	@Field({ nullable: true })
	videoUrl?: string;

	@Field({ defaultValue: false })
	isDraft: boolean;

	@Field({ defaultValue: true })
	sendNotification: boolean;

	// Defaults on so a client that predates this field keeps producing popups.
	@Field({ defaultValue: true })
	showInApp: boolean;

	@Field(() => [String], { nullable: true })
	notificationPlatforms?: string[]; // WEB, ANDROID, IOS

	@Field({ nullable: true })
	targetUrl?: string;

	@Field({ nullable: true })
	translations?: string; // JSON string
}

@InputType()
export class UpdateAnnouncementInput {
	@Field({ nullable: true })
	title?: string;

	@Field({ nullable: true })
	content?: string;

	@Field({ nullable: true })
	category?: string;

	@Field(() => Int, { nullable: true })
	priority?: number;

	@Field({ nullable: true })
	imageUrl?: string;

	@Field({ nullable: true })
	videoUrl?: string;

	@Field({ nullable: true })
	isDraft?: boolean;

	@Field({ nullable: true })
	isActive?: boolean;

	@Field({ nullable: true })
	showInApp?: boolean;

	@Field({ nullable: true })
	targetUrl?: string;

	@Field({ nullable: true })
	translations?: string; // JSON string
}

@InputType()
export class AnnouncementFilterInput {
	@Field({ nullable: true })
	category?: string;

	@Field({ nullable: true })
	isActive?: boolean;

	@Field({ nullable: true })
	isDraft?: boolean;
}
