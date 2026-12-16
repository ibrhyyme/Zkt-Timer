import {Arg, Authorized, Int, Mutation, Query, Resolver} from 'type-graphql';
import {Role} from '../middlewares/auth';
import {getPrisma} from '../database';
import {
	ClientCrashCount,
	ClientCrashGroupDetail,
	ClientCrashGroupRow,
	ClientCrashStep,
	ClientSessionDay,
} from '../schemas/ClientCrash.schema';

/** {"Chrome 103": 4} -> rows, biggest first. */
function toCounts(json: unknown): ClientCrashCount[] {
	if (!json || typeof json !== 'object') return [];
	return Object.entries(json as Record<string, unknown>)
		.map(([key, count]) => ({key, count: Number(count) || 0}))
		.sort((a, b) => b.count - a.count);
}

function toRow(g: any): ClientCrashGroupRow {
	return {
		id: g.id,
		message: g.message,
		fatal: g.fatal,
		top_frame: g.top_frame,
		count: g.count,
		user_count: g._count.users,
		platforms: toCounts(g.platforms),
		first_seen_at: g.first_seen_at,
		last_seen_at: g.last_seen_at,
	};
}

/**
 * Admin side of the client crash reports. Reports come in over REST (server/api/client_crash.ts);
 * see the client-crash skill.
 */
@Resolver()
export class ClientCrashResolver {
	/** Groups that reach the most members first, then the most frequent, then the newest. */
	@Authorized([Role.ADMIN])
	@Query(() => [ClientCrashGroupRow])
	async adminClientCrashGroups(): Promise<ClientCrashGroupRow[]> {
		const groups = await getPrisma().clientCrashGroup.findMany({
			orderBy: [{users: {_count: 'desc'}}, {count: 'desc'}, {last_seen_at: 'desc'}],
			take: 200,
			select: {
				id: true,
				message: true,
				fatal: true,
				top_frame: true,
				count: true,
				platforms: true,
				first_seen_at: true,
				last_seen_at: true,
				_count: {select: {users: true}},
			},
		});
		return groups.map(toRow);
	}

	@Authorized([Role.ADMIN])
	@Query(() => ClientCrashGroupDetail, {nullable: true})
	async adminClientCrashGroup(@Arg('id') id: string): Promise<ClientCrashGroupDetail | null> {
		const g = await getPrisma().clientCrashGroup.findUnique({
			where: {id},
			include: {
				_count: {select: {users: true}},
				users: {
					orderBy: {last_seen_at: 'desc'},
					take: 500,
					select: {
						user_id: true,
						count: true,
						first_seen_at: true,
						last_seen_at: true,
						user: {select: {username: true}},
					},
				},
			},
		});
		if (!g) return null;
		return {
			...toRow(g),
			sample_stack: g.sample_stack,
			resolved_stack: g.resolved_stack,
			component_stack: g.component_stack,
			sample_steps: g.sample_steps as unknown as ClientCrashStep[] | null,
			sample_path: g.sample_path,
			sample_release: g.sample_release,
			browsers: toCounts(g.browsers),
			os: toCounts(g.os),
			users: g.users.map((u) => ({
				user_id: u.user_id,
				username: u.user?.username,
				count: u.count,
				first_seen_at: u.first_seen_at,
				last_seen_at: u.last_seen_at,
			})),
		};
	}

	/** Daily signed-in sessions and crashed sessions, newest first. */
	@Authorized([Role.ADMIN])
	@Query(() => [ClientSessionDay])
	async adminClientSessionDays(
		@Arg('days', () => Int, {nullable: true}) days?: number
	): Promise<ClientSessionDay[]> {
		const take = Math.min(Math.max(days || 30, 1), 365);
		return getPrisma().clientSessionDaily.findMany({orderBy: {day: 'desc'}, take});
	}

	/** After a fix: the group goes, and comes back as new if the error returns. */
	@Authorized([Role.ADMIN])
	@Mutation(() => Boolean)
	async adminDeleteClientCrashGroup(@Arg('id') id: string): Promise<boolean> {
		await getPrisma().clientCrashGroup.deleteMany({where: {id}});
		return true;
	}
}
