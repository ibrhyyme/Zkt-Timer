import { Arg, Authorized, Ctx, FieldResolver, Mutation, Query, Resolver, Root } from 'type-graphql';
import { GraphQLContext } from '../@types/interfaces/server.interface';
import GraphQLError from '../util/graphql_error';
import { ErrorCode } from '../constants/errors';
import { SavedSolve, SavedSolveChange, SaveSolvesResult } from '../schemas/SavedSolve.schema';
import { Profile } from '../schemas/Profile.schema';
import { Solve } from '../schemas/Solve.schema';
import { applySaveChanges, getFavoriteSolves, listSavedSolves, setProfileSolves } from '../models/saved_solve';
import { clampSetAt } from '../util/cube_validation';
import { MAX_PROFILE_SOLVES, MAX_SAVE_CHANGES } from '../../shared/saved_solves';

/**
 * Saved solves. Open to every signed-in member, own solves only. Whether a solve is saved is told
 * to its owner alone (there is no such field on Solve); others see only what the member put on the
 * profile (Profile.favorite_solves).
 */
@Resolver()
export class SavedSolveResolver {
	@Authorized()
	@Query(() => [SavedSolve])
	async mySavedSolves(@Ctx() context: GraphQLContext) {
		return listSavedSolves(context.prisma, context.user.id);
	}

	@Authorized()
	@Mutation(() => SaveSolvesResult)
	async saveSolves(
		@Ctx() context: GraphQLContext,
		@Arg('changes', () => [SavedSolveChange], { validate: false }) changes: SavedSolveChange[]
	) {
		if (!Array.isArray(changes) || !changes.length || changes.length > MAX_SAVE_CHANGES) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Invalid changes');
		}
		const checked = changes.map((change) => {
			// Never later than now: a clock that runs ahead must not win for ever.
			const setAt = clampSetAt(change?.set_at);
			if (!change?.solve_id || typeof change.saved !== 'boolean' || !setAt) {
				throw new GraphQLError(ErrorCode.BAD_INPUT, 'Invalid change');
			}
			return { solve_id: change.solve_id, saved: change.saved, set_at: setAt };
		});
		return applySaveChanges(context.prisma, context.user.id, checked);
	}

	/** The solves shown on the caller's profile, in this order. An empty list shows none. */
	@Authorized()
	@Mutation(() => [SavedSolve])
	async setProfileSolves(
		@Ctx() context: GraphQLContext,
		// validate: false as every [String] arg here: class-validator refuses a primitive array.
		@Arg('ids', () => [String], { validate: false }) ids: string[]
	) {
		const valid = Array.isArray(ids) && ids.length <= MAX_PROFILE_SOLVES && ids.every((id) => !!id);
		if (!valid || new Set(ids).size !== ids.length) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Invalid ids');
		}
		if (!(await setProfileSolves(context.prisma, context.user.id, ids))) {
			throw new GraphQLError(ErrorCode.NOT_FOUND, 'Not a saved solve');
		}
		return listSavedSolves(context.prisma, context.user.id);
	}
}

/**
 * Profile.favorite_solves. Defined here only, not as a @Field on the class: a @Field shadows the
 * resolver in the production build (see Solve.cube).
 */
@Resolver(() => Profile)
export class ProfileFavoriteSolvesResolver {
	@FieldResolver(() => [Solve])
	async favorite_solves(@Root() profile: Profile, @Ctx() context: GraphQLContext) {
		return profile?.user_id ? getFavoriteSolves(context.prisma, profile.user_id) : [];
	}
}
