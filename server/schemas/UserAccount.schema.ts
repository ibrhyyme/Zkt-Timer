import { Field, Int, InterfaceType, ObjectType } from 'type-graphql';
import { Profile } from './Profile.schema';
import { Integration } from './Integration.schema';
import { Badge } from './Badge.schema';
import { Setting } from './Setting.schema';
import { Report } from './Report.schema';
import { BanLog } from './BanLog.schema';
import PaginatedResponse from './Pagination.schema';
import { TimerBackground } from './TimerBackground.schema';
import { NotificationPreference } from './NotificationPreference.schema';
import { PushTokenInfo } from './PushToken.schema';
import { TopSolve } from './TopSolve.schema';
import { TopAverage } from './TopAverage.schema';

@InterfaceType()
class IPublicUserAccount {
	@Field()
	id: string;

	@Field()
	admin: boolean;

	@Field()
	mod: boolean;

	@Field()
	created_at: Date;

	@Field()
	username: string;

	@Field()
	verified: boolean;

	@Field()
	is_pro: boolean;

	@Field({nullable: true})
	pro_expires_at?: Date;

	@Field()
	is_premium: boolean;

	@Field({nullable: true})
	premium_expires_at?: Date;

	@Field({ nullable: true })
	last_solve_at?: Date;

	@Field({ nullable: true })
	last_seen_at?: Date;

	@Field()
	banned_forever: boolean;

	@Field({ nullable: true })
	banned_until?: Date;

	@Field(() => Profile)
	profile?: Profile;

	@Field(() => [Integration])
	integrations?: Integration[];

	@Field(() => [Badge])
	badges?: Badge[];

	@Field(() => [TopSolve])
	top_solves?: TopSolve[];

	@Field(() => [TopAverage])
	top_averages?: TopAverage[];
}

@ObjectType()
export class UserAccountSolvesSummary {
	@Field()
	count: number;

	@Field()
	average: number;

	@Field()
	min_time: number;

	@Field()
	max_time: number;

	@Field()
	sum: number;

	@Field()
	cube_type: string;

	@Field({ nullable: true })
	scramble_subset?: string;
}

@ObjectType()
export class UserAccountSummary {
	@Field(() => [UserAccountSolvesSummary])
	timer_solves: UserAccountSolvesSummary[];

	@Field(() => Int)
	solves: number;

	@Field(() => Int)
	reports_for: number;

	@Field(() => Int)
	reports_created: number;

	@Field(() => Int)
	profile_views: number;

	@Field(() => Int)
	bans: number;
}

@InterfaceType({ implements: IPublicUserAccount })
class IUserAccount extends IPublicUserAccount {
	@Field()
	email: string;

	@Field({nullable: true})
	pending_email?: string;

	@Field()
	email_verified: boolean;

	@Field()
	first_name: string;

	@Field()
	last_name: string;

	@Field()
	offline_hash: string;

	@Field()
	join_country: string;

	@Field({nullable: true})
	has_password?: boolean;

	/** The member's own answer under the welcome message; only ever sent to themselves. */
	@Field({nullable: true})
	acquisition_source?: string;

	@Field(() => TimerBackground)
	timer_background?: TimerBackground;

	@Field(() => [BanLog])
	bans?: BanLog[];
}

/**
 * A linked Google / Apple sign-in as the admin list shows it. Provider and date only:
 * the identity's email and Apple tokens never leave the server.
 */
@ObjectType()
export class AdminSocialIdentity {
	/** 'google' | 'apple' */
	@Field()
	provider: string;

	@Field()
	created_at: Date;
}

@InterfaceType({ implements: IUserAccount })
class IUserAccountForAdmin extends IUserAccount {
	@Field()
	email: string;

	@Field()
	email_verified: boolean;

	@Field()
	first_name: string;

	@Field()
	last_name: string;

	@Field()
	join_ip: string;

	@Field()
	join_country: string;

	@Field(() => [Report])
	reports_for?: Report[];

	@Field(() => NotificationPreference)
	notification_preferences?: NotificationPreference;

	@Field(() => Setting)
	settings?: Setting;

	@Field(() => UserAccountSummary)
	summary?: UserAccountSummary;

	@Field(() => [PushTokenInfo], {nullable: true})
	pushTokens?: PushTokenInfo[];

	@Field({nullable: true})
	iap_platform?: string;

	@Field({nullable: true})
	iap_product_id?: string;

	@Field(() => Date, {nullable: true})
	pro_expires_at?: Date;

	@Field(() => Date, {nullable: true})
	iap_cancellation_at?: Date;

	@Field(() => Date, {nullable: true})
	iap_billing_issue_at?: Date;

	@Field(() => Date, {nullable: true})
	iap_paused_until?: Date;

	@Field(() => Date, {nullable: true})
	iap_latest_event_at?: Date;

	@Field({nullable: true})
	revenuecat_user_id?: string;

	/** When the Pro gift offer went out from the regular solvers list; read only there. */
	@Field(() => Date, {nullable: true})
	pro_gift_offered_at?: Date;

	/** 'web' | 'android' | 'ios' of the latest activity heartbeat. */
	@Field({nullable: true})
	last_platform?: string;

	/** Every device type seen in heartbeats; empty before device tracking began. */
	@Field(() => [String], {nullable: true})
	platforms_seen?: string[];

	@Field(() => [AdminSocialIdentity], {nullable: true})
	social_identities?: AdminSocialIdentity[];
}

@InterfaceType({ implements: IUserAccountForAdmin })
class IInternalUserAccount extends IUserAccountForAdmin {
	// The bcrypt hash. Server-only, never a @Field: no GraphQL type may carry it,
	// even one no query currently returns. Guarded by
	// server/__tests__/graphql_secret_fields.test.ts.
	password?: string;
}

@ObjectType({ implements: IPublicUserAccount })
export class PublicUserAccount extends IPublicUserAccount {
	// Faz 2 native auth: login mutations return the session JWT in the response BODY
	// (not just the X-Session-Token header) so the local-bundle client can read it
	// reliably. Populated only for WebView requests; null for web. See setSessionCookie.
	@Field({ nullable: true })
	session_token?: string;
}

@ObjectType({ implements: [IPublicUserAccount, IUserAccount] })
export class UserAccount extends IUserAccount { }

@ObjectType({ implements: [IPublicUserAccount, IUserAccount, IUserAccountForAdmin] })
export class UserAccountForAdmin extends IUserAccountForAdmin { }

@ObjectType({ implements: [IPublicUserAccount, IUserAccount, IUserAccountForAdmin, IInternalUserAccount] })
export class InternalUserAccount extends IInternalUserAccount { }

@ObjectType()
export class PaginatedUserAccounts extends PaginatedResponse(PublicUserAccount) { }

@ObjectType()
export class PaginatedUserAccountsForAdmin extends PaginatedResponse(UserAccountForAdmin) { }
