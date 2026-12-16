import {Field, Float, Int, ObjectType} from 'type-graphql';

@ObjectType()
export class AdminRetentionCell {
	/** Weeks after the signup week. */
	@Field(() => Int)
	offset: number;

	/** Members of the cohort active that week; null while the week is not over. */
	@Field(() => Int, {nullable: true})
	active?: number | null;

	/** active / cohort size (0..1); null when `active` is null or the cohort is empty. */
	@Field(() => Float, {nullable: true})
	rate?: number | null;
}

@ObjectType()
export class AdminRetentionRow {
	/** Monday of the signup week, YYYY-MM-DD, Istanbul calendar. */
	@Field()
	week: string;

	@Field(() => Int)
	size: number;

	@Field(() => [AdminRetentionCell])
	cells: AdminRetentionCell[];
}

/** Heartbeat minutes and distinct members per page category (shared/util/activity_path.ts). */
@ObjectType()
export class AdminFeatureUsageRow {
	@Field()
	category: string;

	@Field(() => Int)
	minutes_7: number;

	@Field(() => Int)
	members_7: number;

	@Field(() => Int)
	minutes_30: number;

	@Field(() => Int)
	members_30: number;
}

@ObjectType()
export class AdminDeviceCount {
	/** web | android | ios | multiple | unknown (no device recorded yet). */
	@Field()
	kind: string;

	@Field(() => Int)
	count: number;
}

@ObjectType()
export class AdminVisitorPage {
	/** shared/util/activity_path.ts */
	@Field()
	category: string;

	@Field(() => Int)
	count: number;
}

/** Devices that used the app without an account in the last `days` Istanbul days. */
@ObjectType()
export class AdminVisitorStats {
	@Field(() => Int)
	days: number;

	@Field(() => Int)
	devices: number;

	@Field(() => Int)
	solved_1: number;

	@Field(() => Int)
	solved_5: number;

	@Field(() => Int)
	solved_20: number;

	/** Seen on more than one day. */
	@Field(() => Int)
	returned: number;

	@Field(() => Int)
	opened_signup: number;

	/** Signed up, or signed in, by the end of the window. */
	@Field(() => Int)
	joined: number;

	@Field(() => [AdminVisitorPage])
	pages: AdminVisitorPage[];
}

@ObjectType()
export class AdminAnalytics {
	@Field(() => [AdminRetentionRow])
	retention: AdminRetentionRow[];

	@Field(() => [AdminFeatureUsageRow])
	features: AdminFeatureUsageRow[];

	/** Members active in the last 30 days, by the devices they used. */
	@Field(() => [AdminDeviceCount])
	devices: AdminDeviceCount[];

	@Field(() => [AdminVisitorStats])
	visitors: AdminVisitorStats[];
}
