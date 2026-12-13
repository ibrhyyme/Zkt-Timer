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
export class AdminAnalytics {
	@Field(() => [AdminRetentionRow])
	retention: AdminRetentionRow[];

	@Field(() => [AdminFeatureUsageRow])
	features: AdminFeatureUsageRow[];

	/** Members active in the last 30 days, by the devices they used. */
	@Field(() => [AdminDeviceCount])
	devices: AdminDeviceCount[];
}
