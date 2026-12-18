import {Field, Int, ObjectType} from 'type-graphql';
import {PublicUserAccount} from './UserAccount.schema';

/** One day (week, month periods) or one month (year period) of the activity report. */
@ObjectType()
export class AdminActivityBucket {
	/** YYYY-MM-DD for a day, YYYY-MM for a month. */
	@Field()
	key: string;

	@Field(() => Int)
	members: number;

	@Field(() => Int)
	anon: number;

	@Field(() => Int)
	member_minutes: number;

	@Field(() => Int)
	solves: number;

	@Field(() => Int)
	signups: number;
}

@ObjectType()
export class AdminActivityMemberRow {
	@Field(() => PublicUserAccount)
	user: PublicUserAccount;

	@Field(() => Int)
	active_minutes: number;

	/** Days of the period the member was active on. */
	@Field(() => Int)
	active_days: number;

	@Field({nullable: true})
	last_seen_at?: Date;
}

@ObjectType()
export class AdminActivityReport {
	@Field()
	period: string;

	/** First and last day of the period, Istanbul calendar, both inclusive. */
	@Field()
	from: string;

	@Field()
	to: string;

	/** Distinct members active in the whole period (not the sum of the buckets). */
	@Field(() => Int)
	members: number;

	/** Distinct devices used without an account in the whole period. */
	@Field(() => Int)
	anon: number;

	@Field(() => Int)
	member_minutes: number;

	@Field(() => Int)
	solves: number;

	@Field(() => Int)
	signups: number;

	/** Days of a week or month, months of a year; empty for a single day. */
	@Field(() => [AdminActivityBucket])
	buckets: AdminActivityBucket[];

	/** Members by active time, at most MEMBER_LIMIT; `members` counts them all. */
	@Field(() => [AdminActivityMemberRow])
	top_members: AdminActivityMemberRow[];

	/** The first day anonymous devices were counted, null before any. */
	@Field({nullable: true})
	anon_since?: string;
}

@ObjectType()
export class AdminTopSolverRow {
	@Field(() => PublicUserAccount)
	user: PublicUserAccount;

	/** Timer solves written to the server in the range: what the solve cards count. */
	@Field(() => Int)
	solves: number;

	/** Of those, the ones actually done in the range; the rest are imports or late syncs. */
	@Field(() => Int)
	done_in_range: number;
}

@ObjectType()
export class AdminTopSolvers {
	@Field(() => [AdminTopSolverRow])
	rows: AdminTopSolverRow[];

	@Field(() => Int)
	total_solvers: number;

	@Field(() => Int)
	total_solves: number;
}
