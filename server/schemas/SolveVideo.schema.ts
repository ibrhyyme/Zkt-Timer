import {ObjectType, Field, Int} from 'type-graphql';

/** Solve videos shared and saved to the gallery, as running totals. */
@ObjectType()
export class SolveVideoCounts {
	@Field(() => Int)
	shared: number;

	@Field(() => Int)
	saved: number;
}
