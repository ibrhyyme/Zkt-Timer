import {Field, InputType, Int, ObjectType} from 'type-graphql';

/** A WCA competition's Pro gift with its numbers, as the admin list shows it. */
@ObjectType()
export class WcaProGiftCampaignInfo {
	@Field()
	id: string;

	@Field()
	competition_id: string;

	@Field()
	competition_name: string;

	@Field()
	start_date: Date;

	@Field()
	end_date: Date;

	@Field()
	closes_at: Date;

	/** Closed by hand, before closes_at. */
	@Field()
	closed_by_hand: boolean;

	@Field()
	is_open: boolean;

	@Field(() => Int)
	days: number;

	@Field(() => Int)
	registered_count: number;

	@Field({nullable: true})
	roster_synced_at?: Date;

	@Field(() => Int)
	granted_count: number;

	/** Store subscribers whose gift starts when the subscription ends. */
	@Field(() => Int)
	waiting_count: number;

	@Field(() => Int)
	skipped_count: number;

	@Field(() => Int)
	family_codes: number;

	@Field(() => Int)
	family_used: number;

	@Field(() => Int)
	staff_codes: number;

	@Field(() => Int)
	staff_used: number;
}

@ObjectType()
export class WcaProGiftInfo {
	@Field()
	id: string;

	@Field({nullable: true})
	username?: string;

	@Field({nullable: true})
	wca_id?: string;

	@Field()
	status: string;

	@Field({nullable: true})
	skip_reason?: string;

	@Field({nullable: true})
	pro_until?: Date;
}

@ObjectType()
export class WcaProGiftCode {
	@Field()
	code: string;

	/** family | staff */
	@Field()
	audience: string;

	@Field(() => Int)
	days: number;

	@Field({nullable: true})
	expires_at?: Date;

	@Field()
	used: boolean;

	@Field({nullable: true})
	used_by?: string;
}

@InputType()
export class WcaProGiftInput {
	/** WCA competition id, or the address of its WCA page. */
	@Field()
	competition: string;

	@Field(() => Int)
	days: number;

	@Field(() => Int)
	family_count: number;

	@Field(() => Int)
	family_days: number;

	@Field(() => Int)
	staff_count: number;

	@Field(() => Int)
	staff_days: number;
}
