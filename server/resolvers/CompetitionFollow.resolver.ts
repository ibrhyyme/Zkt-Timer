import {Arg, Authorized, Ctx, Mutation, Query, Resolver} from 'type-graphql';
import {GraphQLContext} from '../@types/interfaces/server.interface';
import {Role} from '../middlewares/auth';
import GraphQLError from '../util/graphql_error';
import {ErrorCode} from '../constants/errors';
import {CompetitionFollow, FollowCompetitorInput} from '../schemas/CompetitionFollow.schema';
import {getPrisma} from '../database';
import {getIntegration} from '../models/integration';
import {Consts} from '../../shared/consts';
import {ensureWatches} from '../services/CompetitionLifecycleDiscovery';
import {baselineRounds} from '../services/WcaNotificationState';
import {logger} from '../services/logger';

@Resolver()
export class CompetitionFollowResolver {
	@Authorized([Role.LOGGED_IN])
	@Query(() => [CompetitionFollow])
	async myCompetitionFollows(
		@Ctx() context: GraphQLContext,
		@Arg('competitionId') competitionId: string
	): Promise<CompetitionFollow[]> {
		return getPrisma().competitionFollow.findMany({
			where: {
				user_id: context.user.id,
				competition_id: competitionId,
			},
			orderBy: {created_at: 'asc'},
		}) as any;
	}

	@Authorized([Role.LOGGED_IN, Role.PRO])
	@Mutation(() => CompetitionFollow)
	async followCompetitor(
		@Ctx() context: GraphQLContext,
		@Arg('input') input: FollowCompetitorInput
	): Promise<CompetitionFollow> {
		const {user} = context;
		const competitionId = input.competition_id.trim();
		const name = input.name.trim();

		if (!competitionId || !name || !Number.isFinite(input.registrant_id)) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Invalid follow input');
		}

		// Self-follow guard: reject if user matches their own WCA account
		if (input.wca_id) {
			const myWca = await getIntegration(user, 'wca');
			if (myWca?.wca_id && myWca.wca_id === input.wca_id) {
				throw new GraphQLError(ErrorCode.BAD_INPUT, 'Cannot follow yourself');
			}
		}

		// Existing follow check (idempotent)
		const mine = {
			user_id_competition_id_followed_registrant_id: {
				user_id: user.id,
				competition_id: competitionId,
				followed_registrant_id: input.registrant_id,
			},
		};
		const existing = await getPrisma().competitionFollow.findUnique({where: mine});
		if (existing) return existing as any;

		// What this person already did there is not news to a new follower. Written
		// together with the follow, so the cron never sees one without the other.
		const known = await baselineRounds(competitionId, {wcaId: input.wca_id, registrantId: input.registrant_id, name});

		let created: any;
		try {
			created = await getPrisma().$transaction(async (tx) => {
				// One follow at a time per user, so parallel taps cannot pass the limit together.
				await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`follow:${user.id}`}))`;
				const count = await tx.competitionFollow.count({where: {user_id: user.id, competition_id: competitionId}});
				if (count >= Consts.MAX_COMPETITION_FOLLOWS) {
					throw new GraphQLError(
						ErrorCode.FORBIDDEN,
						`Max ${Consts.MAX_COMPETITION_FOLLOWS} follows per competition`
					);
				}
				return tx.competitionFollow.create({
					data: {
						user_id: user.id,
						competition_id: competitionId,
						followed_registrant_id: input.registrant_id,
						followed_wca_id: input.wca_id ?? null,
						followed_name: name,
						notified_rounds: {create: known},
					},
				});
			});
		} catch (err: any) {
			// The same follow twice at once: the other request wrote it.
			if (err?.code !== 'P2002') throw err;
			created = await getPrisma().competitionFollow.findUnique({where: mine});
		}

		// The crons read the competition's dates from its watch.
		ensureWatches([competitionId]).catch((err: any) =>
			logger.warn('[CompetitionFollow] watch failed', {competitionId, err: err?.message})
		);

		return created;
	}

	@Authorized([Role.LOGGED_IN])
	@Mutation(() => Boolean)
	async unfollowCompetitor(
		@Ctx() context: GraphQLContext,
		@Arg('id') id: string
	): Promise<boolean> {
		const follow = await getPrisma().competitionFollow.findUnique({where: {id}});
		if (!follow) {
			return true;
		}
		if (follow.user_id !== context.user.id) {
			throw new GraphQLError(ErrorCode.FORBIDDEN, 'Not your follow');
		}
		await getPrisma().competitionFollow.delete({where: {id}});
		return true;
	}
}
