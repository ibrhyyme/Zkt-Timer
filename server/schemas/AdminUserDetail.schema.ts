import {Field, Int, ObjectType} from 'type-graphql';

/** The member's Pro or Premium as `classifyMembership` reads it (server/util/pro_membership.ts). */
@ObjectType()
export class AdminUserMembership {
	/** 'pro' | 'premium' */
	@Field()
	tier: string;

	/** 'lifetime' | 'yearly' | 'monthly' | 'other' | 'promo' | 'competition' | 'admin' */
	@Field()
	source: string;

	/** 'active' | 'cancelled' | 'billing_issue' */
	@Field()
	status: string;

	@Field(() => Date, {nullable: true})
	expires_at?: Date;

	@Field(() => Date, {nullable: true})
	last_event_at?: Date;

	@Field({nullable: true})
	promo_code?: string;
}

@ObjectType()
export class AdminUserPromoRedemption {
	@Field()
	code: string;

	/** 'pro' | 'premium' */
	@Field()
	membership_type: string;

	/** -1 = never ends. */
	@Field(() => Int)
	duration_minutes: number;

	@Field()
	redeemed_at: Date;
}

/** One row per platform the member has a push token on, with its latest refresh. */
@ObjectType()
export class AdminUserPushDevice {
	/** 'WEB' | 'ANDROID' | 'IOS' */
	@Field()
	platform: string;

	@Field(() => Int)
	token_count: number;

	@Field()
	updated_at: Date;
}

/** What the admin user page shows beyond getUserAccountForAdmin. */
@ObjectType()
export class AdminUserDetail {
	/** Null for a Basic member. */
	@Field(() => AdminUserMembership, {nullable: true})
	membership?: AdminUserMembership;

	@Field(() => [AdminUserPromoRedemption])
	promo_redemptions: AdminUserPromoRedemption[];

	@Field(() => [AdminUserPushDevice])
	push_devices: AdminUserPushDevice[];
}
