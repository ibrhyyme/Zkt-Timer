import { ObjectType, Field, InputType, Int, Float } from 'type-graphql';

@ObjectType()
export class TrainerLearnedType {
	@Field()
	alg_id: string;

	/** 0 none, 1 learning, 2 learned */
	@Field(() => Int)
	status: number;

	/** Epoch milliseconds of the change on the device that made it. */
	@Field(() => Float)
	changed_at: number;
}

@InputType()
export class TrainerLearnedInput {
	@Field()
	alg_id: string;

	@Field(() => Int)
	status: number;

	@Field(() => Float)
	changed_at: number;
}
