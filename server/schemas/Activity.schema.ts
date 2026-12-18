import {ObjectType, Field, Int} from 'type-graphql';

@ObjectType()
export class ActivityHeartbeatResult {
	@Field()
	success: boolean;
}

@ObjectType()
export class UserPageActivityRow {
	// Normalized page category (see shared/util/activity_path.ts)
	@Field()
	path: string;

	@Field(() => Int)
	minutes: number;
}

@ObjectType()
export class UserDailyActivityResult {
	@Field(() => [UserPageActivityRow])
	rows: UserPageActivityRow[];

	@Field(() => Int)
	total_minutes: number;
}
