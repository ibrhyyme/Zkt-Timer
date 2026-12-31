import {Field, Float, ObjectType, InputType, Int} from 'type-graphql';

@ObjectType()
export class FeatureOverrideUser {
	@Field()
	id: string;

	@Field()
	username: string;
}

@ObjectType()
export class FeatureOverrideEntry {
	@Field()
	feature: string;

	@Field()
	mode: string;

	@Field(() => [FeatureOverrideUser])
	users: FeatureOverrideUser[];
}

@InputType()
export class FeatureOverrideUserInput {
	@Field()
	id: string;

	@Field()
	username: string;
}

@InputType()
export class FeatureOverrideEntryInput {
	@Field()
	feature: string;

	@Field()
	mode: string;

	@Field(() => [FeatureOverrideUserInput], {nullable: true})
	users?: FeatureOverrideUserInput[];
}

@ObjectType()
export class SiteConfig {
	@Field()
	id: string;

	@Field()
	maintenance_mode: boolean;

	@Field()
	trainer_enabled: boolean;

	@Field()
	community_enabled: boolean;

	@Field()
	leaderboards_enabled: boolean;

	@Field()
	rooms_enabled: boolean;

	@Field()
	battle_enabled: boolean;

	@Field()
	messaging_enabled: boolean;

	@Field({nullable: true})
	presence_enabled: boolean;

	@Field()
	pro_enabled: boolean;

	@Field()
	wca_backfill_enabled: boolean;

	@Field({nullable: true})
	zkt_backfill_enabled: boolean;

	@Field()
	smart_telemetry_enabled: boolean;

	/** Nullable: a config cached before the column existed lacks it (read as off). */
	@Field({nullable: true})
	magnet_telemetry_enabled?: boolean;

	/** Online Battle switch, off by default. Nullable: a config cached before the column existed lacks it (read as off). */
	@Field({nullable: true})
	online_battle_enabled?: boolean;

	/** See schema.prisma SiteConfig.method_steps_version. Nullable: an older cached config lacks it. */
	@Field(() => Int, {nullable: true})
	method_steps_version?: number;

	/** Welcome message to new members, off by default. Nullable: an older cached config lacks it. */
	@Field({nullable: true})
	welcome_message_enabled?: boolean;

	/** Google + Apple sign-in, off by default. Nullable: an older cached config lacks it. */
	@Field({nullable: true})
	social_login_enabled?: boolean;

	/** Solve video, off by default. Nullable: an older cached config lacks it. */
	@Field({nullable: true})
	solve_video_enabled?: boolean;

	/** The ad for signed-out visitors on the web, off by default. Nullable: an older cached config lacks it. */
	@Field({nullable: true})
	guest_ads_enabled?: boolean;

	@Field(() => [FeatureOverrideEntry])
	featureOverrides: FeatureOverrideEntry[];

	@Field()
	updated_at: Date;
}

@ObjectType()
export class BackfillResult {
	@Field(() => Int)
	total: number;

	@Field(() => Int)
	filled: number;

	@Field(() => Int)
	tokenFailed: number;

	@Field(() => Int)
	revoked: number;

	@Field(() => Int)
	noWcaId: number;

	@Field(() => Int)
	rateLimited: number;

	@Field(() => Int)
	error: number;

	@Field(() => Int)
	recordsTotal: number;

	@Field(() => Int)
	recordsFilled: number;

	@Field(() => Int)
	recordsError: number;
}

/**
 * Deliberately not reusing BackfillResult: that shape is WCA's story (token
 * refresh, revoke, rate limit, per-user record fetch), none of which happens
 * against our own federation. One bulk call either answers or it does not.
 */
@ObjectType()
export class ZktBackfillResult {
	@Field(() => Int)
	total: number;

	@Field(() => Int)
	filled: number;

	/** Asked for, but the federation has not minted an ID for them yet. */
	@Field(() => Int)
	stillNull: number;

	/** The returned ZKT ID already belongs to another local account. */
	@Field(() => Int)
	conflict: number;

	@Field(() => Int)
	error: number;
}

@ObjectType()
export class MethodStepsBackfillResult {
	@Field(() => Int)
	totalCandidates: number;

	@Field(() => Int)
	processed: number;

	@Field(() => Int)
	filled: number;

	@Field(() => Int)
	skippedNoTurns: number;

	@Field(() => Int)
	skippedAlreadyHasSteps: number;

	@Field(() => Int)
	downgraded: number;

	@Field(() => Int)
	error: number;

	/** Solves whose analysis now names a different method than it did before the run. */
	@Field(() => Int)
	methodChanged: number;

	/** The job runs in the background; the admin panel polls until this turns false. */
	@Field(() => Boolean)
	running: boolean;

	@Field(() => String, {nullable: true})
	startedAt: string | null;

	@Field(() => String, {nullable: true})
	finishedAt: string | null;
}

@ObjectType()
export class WcaStats {
	@Field(() => Int)
	totalUsers: number;

	@Field(() => Int)
	wcaConnected: number;

	@Field(() => Int)
	wcaWithId: number;

	@Field(() => Int)
	wcaWithoutId: number;

	@Field(() => Int)
	wcaWithoutUserId: number;

	@Field(() => Int)
	wcaRevoked: number;

	@Field(() => Int)
	wcaBackfillPending: number;

	// --- Zeka Kupu Turkiye federation ---------------------------------------
	// Same panel, second identity provider. A member is "connected" as soon as
	// they link, but only gets a ZKT ID once their first result is published, so
	// the two numbers are read together: the gap is people who linked and have
	// not competed yet.
	@Field(() => Int)
	zktConnected: number;

	@Field(() => Int)
	zktWithId: number;

	@Field(() => Int)
	zktWithoutId: number;

	@Field(() => Int)
	zktRevoked: number;

	/** Members holding BOTH links — the overlap between the two federations. */
	@Field(() => Int)
	bothConnected: number;
}

/** One Istanbul calendar day of a dashboard series. */
@ObjectType()
export class AdminDailyCount {
	/** YYYY-MM-DD on the Istanbul calendar. */
	@Field(() => String)
	day: string;

	@Field(() => Int)
	count: number;
}

/** What the stores took in for one plan in one month. Refunds are already subtracted. */
@ObjectType()
export class AdminRevenueBucket {
	/** YYYY-MM on the Istanbul calendar. */
	@Field()
	month: string;

	/** monthly | yearly | lifetime | unknown */
	@Field()
	plan: string;

	@Field(() => Int)
	payments: number;

	@Field(() => Int)
	refunds: number;

	@Field(() => Float)
	gross_usd: number;

	/** After the store's share and tax, RevenueCat's estimate. */
	@Field(() => Float)
	net_usd: number;

	/** null until a payment in lira has shown the rate. */
	@Field(() => Float, {nullable: true})
	gross_try: number | null;

	@Field(() => Float, {nullable: true})
	net_try: number | null;
}

@ObjectType()
export class AdminStoreMemberCount {
	@Field()
	plan: string;

	@Field(() => Int)
	paying: number;

	@Field(() => Int)
	trial: number;

	/** Switched the renewal off: Pro ends with the running period. */
	@Field(() => Int)
	cancelled: number;
}

@ObjectType()
export class AdminDashboardStats {
	@Field(() => Int)
	total_users: number;

	/**
	 * Members with at least one activity heartbeat in the running day, week (from Monday)
	 * and month, Istanbul calendar. The same source as the lists the cards open.
	 */
	@Field(() => Int)
	dau: number;

	@Field(() => Int)
	wau: number;

	@Field(() => Int)
	mau: number;

	/** The same counts for the previous period up to the same point (see dashboard_windows.ts). */
	@Field(() => Int)
	dau_prev: number;

	@Field(() => Int)
	wau_prev: number;

	@Field(() => Int)
	mau_prev: number;

	/** Daily active members for the last 30 Istanbul days, oldest first, today last. */
	@Field(() => [AdminDailyCount])
	dau_series: AdminDailyCount[];

	/**
	 * Members active in the running Istanbul calendar year: last_seen_at, because the
	 * heartbeats behind dau/wau/mau are kept for 90 days only.
	 */
	@Field(() => Int)
	yau: number;

	/**
	 * Devices that used the app without signing in, from DailyVisitor (one ping per device
	 * a day): a device signed in at any point in the window counts as a member, not here.
	 * Total users = member count + this. Same windows as dau/wau/mau.
	 */
	@Field(() => Int)
	anon_dau: number;

	@Field(() => Int)
	anon_wau: number;

	@Field(() => Int)
	anon_mau: number;

	@Field(() => Int)
	anon_yau: number;

	/** Null while anonymous counting does not yet cover the previous window. */
	@Field(() => Int, {nullable: true})
	anon_dau_prev: number | null;

	@Field(() => Int, {nullable: true})
	anon_wau_prev: number | null;

	@Field(() => Int, {nullable: true})
	anon_mau_prev: number | null;

	/** Anonymous devices per day, the same 30 days as dau_series. */
	@Field(() => [AdminDailyCount])
	anon_series: AdminDailyCount[];

	/** The oldest anonymous count kept: when counting began, or null before the first ping. */
	@Field(() => Date, {nullable: true})
	anon_since: Date | null;

	@Field(() => Int)
	signups_today: number;

	@Field(() => Int)
	signups_week: number;

	@Field(() => Int)
	signups_today_prev: number;

	@Field(() => Int)
	signups_week_prev: number;

	@Field(() => Int)
	solves_today: number;

	@Field(() => Int)
	solves_week: number;

	@Field(() => Int)
	solves_today_prev: number;

	@Field(() => Int)
	solves_week_prev: number;

	@Field(() => Int)
	solves_total: number;

	@Field(() => Int)
	pro_users_count: number;

	/** Pro bought in a store (iap_product_id set), as opposed to an admin or promo grant. */
	@Field(() => Int)
	pro_paid_count: number;

	/** Store payments since the first recorded one, by month and plan. */
	@Field(() => [AdminRevenueBucket])
	store_revenue: AdminRevenueBucket[];

	/** The members behind pro_paid_count, by plan. */
	@Field(() => [AdminStoreMemberCount])
	store_members: AdminStoreMemberCount[];

	/** Pro or Premium whose end date falls within the next 7 days (the Pro list's "ends soon"). */
	@Field(() => Int)
	pro_expiring_count: number;

	/** Store Pro the store reports a failed payment for (classifyMembership's billing_issue). */
	@Field(() => Int)
	pro_billing_issue_count: number;

	@Field(() => Int)
	pending_reports_count: number;

	@Field(() => Int)
	pending_support_tickets_count: number;

	/** Open direct-message reports. */
	@Field(() => Int)
	pending_message_reports_count: number;

	/**
	 * Signed-in members online at load time. The dashboard shows the live socket list's
	 * length instead; kept for older bundles.
	 */
	@Field(() => Int)
	online_users: number;

	/** Devices online with no signed-in member at load time (tabs of one device count once). */
	@Field(() => Int)
	online_anonymous: number;

	@Field(() => Int)
	wca_connected: number;

	/** Members with a linked Zeka Kupu Turkiye account. */
	@Field(() => Int)
	zkt_connected: number;

	/**
	 * Product version currently live (CalVer "26.8.1"), computed per deploy and
	 * injected as APP_VERSION. This is the number announced to users; 'dev' on
	 * local runs.
	 */
	@Field(() => String, {nullable: true})
	app_version?: string;

	/** Git SHA of the running build — the value that busts asset caches. */
	@Field(() => String, {nullable: true})
	build_sha?: string;
}

@InputType()
export class UpdateSiteConfigInput {
	@Field({nullable: true})
	maintenance_mode?: boolean;

	@Field({nullable: true})
	trainer_enabled?: boolean;

	@Field({nullable: true})
	community_enabled?: boolean;

	@Field({nullable: true})
	leaderboards_enabled?: boolean;

	@Field({nullable: true})
	rooms_enabled?: boolean;

	@Field({nullable: true})
	battle_enabled?: boolean;

	@Field({nullable: true})
	messaging_enabled?: boolean;

	@Field({nullable: true})
	presence_enabled?: boolean;

	@Field({nullable: true})
	pro_enabled?: boolean;

	@Field({nullable: true})
	wca_backfill_enabled?: boolean;

	@Field({nullable: true})
	zkt_backfill_enabled?: boolean;

	@Field({nullable: true})
	smart_telemetry_enabled?: boolean;

	@Field({nullable: true})
	magnet_telemetry_enabled?: boolean;

	@Field({nullable: true})
	online_battle_enabled?: boolean;

	@Field({nullable: true})
	welcome_message_enabled?: boolean;

	@Field({nullable: true})
	social_login_enabled?: boolean;

	@Field({nullable: true})
	solve_video_enabled?: boolean;

	@Field({nullable: true})
	guest_ads_enabled?: boolean;

	@Field(() => [FeatureOverrideEntryInput], {nullable: true})
	featureOverrides?: FeatureOverrideEntryInput[];
}
