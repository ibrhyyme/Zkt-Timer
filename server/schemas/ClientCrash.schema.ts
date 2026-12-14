import {Field, Int, ObjectType} from 'type-graphql';

/** One bucket of a distribution counter ("Chrome 103": 4). */
@ObjectType()
export class ClientCrashCount {
	@Field()
	key: string;

	@Field(() => Int)
	count: number;
}

/** A row of the admin crash list (client/components/admin/crashes/). */
@ObjectType()
export class ClientCrashGroupRow {
	@Field()
	id: string;

	@Field()
	message: string;

	@Field()
	fatal: boolean;

	@Field({nullable: true})
	top_frame?: string;

	@Field(() => Int)
	count: number;

	/** Distinct signed-in members; anonymous reports only add to `count`. */
	@Field(() => Int)
	user_count: number;

	@Field(() => [ClientCrashCount])
	platforms: ClientCrashCount[];

	@Field()
	first_seen_at: Date;

	@Field()
	last_seen_at: Date;
}

@ObjectType()
export class ClientCrashUserRow {
	@Field()
	user_id: string;

	@Field({nullable: true})
	username?: string;

	@Field(() => Int)
	count: number;

	@Field()
	first_seen_at: Date;

	@Field()
	last_seen_at: Date;
}

@ObjectType()
export class ClientCrashGroupDetail extends ClientCrashGroupRow {
	@Field()
	sample_stack: string;

	/** The sample stack mapped to source files; null when the report's build had no map here. */
	@Field({nullable: true})
	resolved_stack?: string;

	@Field({nullable: true})
	component_stack?: string;

	@Field({nullable: true})
	sample_path?: string;

	@Field({nullable: true})
	sample_release?: string;

	@Field(() => [ClientCrashCount])
	browsers: ClientCrashCount[];

	@Field(() => [ClientCrashCount])
	os: ClientCrashCount[];

	@Field(() => [ClientCrashUserRow])
	users: ClientCrashUserRow[];
}

@ObjectType()
export class ClientSessionDay {
	@Field()
	day: string;

	@Field(() => Int)
	sessions: number;

	@Field(() => Int)
	crashed_sessions: number;
}
