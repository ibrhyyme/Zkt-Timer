import { Field, InputType, Int, ObjectType } from 'type-graphql';

/** A solve the caller saved, or saved once and removed (saved: false). */
@ObjectType()
export class SavedSolve {
	@Field()
	solve_id: string;

	@Field()
	saved: boolean;

	/** When the member pressed save. The newer press wins across devices. */
	@Field()
	set_at: Date;

	/** 1 to 3: its place on the profile. Null: not shown there. */
	@Field(() => Int, { nullable: true })
	profile_place?: number;
}

@InputType()
export class SavedSolveChange {
	@Field()
	solve_id: string;

	@Field()
	saved: boolean;

	@Field()
	set_at: Date;
}

/** Answer to saveSolves. What is in none of the lists did not change anything. */
@ObjectType()
export class SaveSolvesResult {
	/** The stored rows of the changes the server could judge: this change, or a newer one from another device. */
	@Field(() => [SavedSolve])
	saved_solves: SavedSolve[];

	/** The server does not have these solves yet; the client keeps the change and sends it again. */
	@Field(() => [String])
	waiting: string[];

	/** Deleted on another device, or not the caller's. */
	@Field(() => [String])
	gone: string[];
}
