import {Arg, Authorized, Ctx, Int, Query, Resolver} from 'type-graphql';
import {GraphQLContext} from '../@types/interfaces/server.interface';
import {Role} from '../middlewares/auth';
import GraphQLError from '../util/graphql_error';
import {ErrorCode} from '../constants/errors';
import {YearReview} from '../schemas/YearReview.schema';
import {loadYearReview} from '../services/year_review/load';

/** The first year anyone can ask for; later years open on their own. */
const FIRST_REVIEW_YEAR = 2026;

@Resolver()
export class YearReviewResolver {
	/**
	 * The signed-in user's year: timer, WCA and ZKT competitions, Online Battle. Open to every
	 * tier (owner, 2026-12-15). `timeZone` is the device's IANA zone, so hours and days are the
	 * user's own; an unknown zone falls back to UTC.
	 */
	@Authorized([Role.LOGGED_IN])
	@Query(() => YearReview)
	async yearReview(
		@Ctx() context: GraphQLContext,
		@Arg('year', () => Int) year: number,
		@Arg('timeZone', () => String, {nullable: true}) timeZone?: string
	): Promise<YearReview> {
		if (year < FIRST_REVIEW_YEAR || year > new Date().getUTCFullYear()) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'No review for that year');
		}
		return (await loadYearReview(context.user.id, year, timeZone || null)) as YearReview;
	}
}
