import {Arg, Authorized, Mutation, Query, Resolver} from 'type-graphql';
import {Role} from '../middlewares/auth';
import {getPrisma} from '../database';
import GraphQLError from '../util/graphql_error';
import {ErrorCode} from '../constants/errors';
import {SolveVideoCounts} from '../schemas/SolveVideo.schema';

const COUNTER_KEYS = {shared: 'solve_video_shared', saved: 'solve_video_saved'} as const;
type SolveVideoAction = keyof typeof COUNTER_KEYS;

/**
 * The solve video is made and sent on the phone; the server only counts how often one is
 * shared or saved. A plain total per action: no user, no video, no target app is stored.
 */
@Resolver()
export class SolveVideoResolver {
	@Authorized([Role.LOGGED_IN])
	@Mutation(() => Boolean)
	async countSolveVideo(@Arg('action') action: string): Promise<boolean> {
		if (!Object.prototype.hasOwnProperty.call(COUNTER_KEYS, action)) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Invalid action');
		}
		const key = COUNTER_KEYS[action as SolveVideoAction];
		await getPrisma().usageCounter.upsert({
			where: {key},
			create: {key, count: 1},
			update: {count: {increment: 1}},
		});
		return true;
	}

	@Authorized([Role.ADMIN])
	@Query(() => SolveVideoCounts)
	async adminSolveVideoCounts(): Promise<SolveVideoCounts> {
		const rows = await getPrisma().usageCounter.findMany({
			where: {key: {in: Object.values(COUNTER_KEYS)}},
			select: {key: true, count: true},
		});
		const count = (key: string) => rows.find((r) => r.key === key)?.count ?? 0;
		return {shared: count(COUNTER_KEYS.shared), saved: count(COUNTER_KEYS.saved)};
	}
}
