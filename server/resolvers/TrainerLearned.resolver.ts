import { Resolver, Query, Mutation, Arg, Ctx, Authorized } from 'type-graphql';
import { GraphQLContext } from '../@types/interfaces/server.interface';
import { TrainerLearnedType, TrainerLearnedInput } from '../schemas/TrainerLearned.schema';
import GraphQLError from '../util/graphql_error';
import { ErrorCode } from '../constants/errors';
import { Role } from '../middlewares/auth';
import { cleanLearnedEntries, TRAINER_LEARNED_MAX_ENTRIES } from '../util/trainer_learned';

/** Trainer learning marks (none / learning / learned), one row per algorithm, shared by the user's devices. */
@Resolver()
export class TrainerLearnedResolver {
	@Authorized([Role.LOGGED_IN])
	@Query(() => [TrainerLearnedType])
	async myTrainerLearned(@Ctx() context: GraphQLContext): Promise<TrainerLearnedType[]> {
		const rows = await context.prisma.trainerLearned.findMany({
			where: { user_id: context.user.id },
			select: { alg_id: true, status: true, changed_at: true },
		});
		return rows.map((row) => ({ ...row, changed_at: row.changed_at.getTime() }));
	}

	/**
	 * Stores the marks that are newer than what the account has. The comparison sits in the
	 * statement itself, so two devices uploading together cannot put an older mark on top.
	 * On equal times (marks from before the sync, sent with 0) the further status stays.
	 */
	@Authorized([Role.LOGGED_IN])
	@Mutation(() => Boolean)
	async saveTrainerLearned(
		@Arg('entries', () => [TrainerLearnedInput]) entries: TrainerLearnedInput[],
		@Ctx() context: GraphQLContext
	): Promise<boolean> {
		if (entries.length > TRAINER_LEARNED_MAX_ENTRIES) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Too many entries');
		}
		const rows = cleanLearnedEntries(entries, Date.now());
		if (!rows.length) return true;

		await context.prisma.$executeRaw`
			INSERT INTO trainer_learned (user_id, alg_id, status, changed_at)
			SELECT ${context.user.id}::text, e.alg_id, e.status, to_timestamp(e.ms / 1000.0) AT TIME ZONE 'UTC'
			FROM unnest(
				${rows.map((r) => r.alg_id)}::text[],
				${rows.map((r) => r.status)}::int[],
				${rows.map((r) => r.changed_at)}::float8[]
			) AS e(alg_id, status, ms)
			ON CONFLICT (user_id, alg_id) DO UPDATE
			SET status = EXCLUDED.status, changed_at = EXCLUDED.changed_at
			WHERE EXCLUDED.changed_at > trainer_learned.changed_at
				OR (EXCLUDED.changed_at = trainer_learned.changed_at AND EXCLUDED.status > trainer_learned.status)
		`;
		return true;
	}
}
