import { Arg, Authorized, Ctx, Int, Mutation, Query, Resolver } from 'type-graphql';
import { GraphQLContext } from '../@types/interfaces/server.interface';
import { Role } from '../middlewares/auth';
import GraphQLError from '../util/graphql_error';
import { ErrorCode } from '../constants/errors';
import {
	PaginatedUserAccounts, PaginatedUserAccountsForAdmin,
	PublicUserAccount,
	UserAccount,
	UserAccountForAdmin
} from '../schemas/UserAccount.schema';
import { getUserAccountForAdmin } from '../models/admin';
import { BanLog, BanUserInput } from '../schemas/BanLog.schema';
import {
	banUserAccountForever,
	banUserAccountUntil,
	getUserById,
	getUserByIdOrThrow404,
	getUserByIdWithSettings,
	isUserBanned,
	adminUserSearch,
	unbanUserAccount,
	updateUserAccountWithParams, publicUserInclude
} from '../models/user_account';
import { deleteAllPublishedSolves } from '../models/top_solve';
import MembershipGrantedNotification from '../resources/notification_types/membership_granted';
import { createBanLog, deactivateAllBanLogs } from '../models/ban_log';
import { resolveReportsOfUserId } from './Report.resolver';
import { PaginationArgsInput, AdminUserFiltersInput, AdminUserSortInput, AdminUserSortField } from '../schemas/Pagination.schema';
import { getPaginatedResponse, PaginatedRequestInput } from '../util/pagination/paginated_response';
import { adminUserFilterConditions, adminUserSearchCondition } from '../util/admin_user_search';
import { auditLabelFor, recordAdminAction } from '../services/admin_audit';
import { sendPushToUser } from '../services/push';
import { deleteAccountCompletely } from '../services/account_deletion';
import { AdminSendPushResult } from '../schemas/PushToken.schema';
import { BackfillResult, ZktBackfillResult, WcaStats, MethodStepsBackfillResult, AdminDashboardStats } from '../schemas/SiteConfig.schema';
import { getMethodStepsReindexStatus, startMethodStepsReindex } from '../services/method_steps_reindex';
import { disconnectUserSockets } from '../services/socket_util';
import { getPrisma } from '../database';
import axios from 'axios';
import { runWcaBackfill } from '../services/WcaBackfillService';
import { runZktBackfill } from '../services/ZktBackfillService';
import { archiveCompetition } from '../services/CompetitionArchiveService';
import { BulkArchiveResult, ReindexESResult } from '../schemas/ArchiveAdmin.schema';
import { ARCHIVED_COMP_INDEX, bootstrapArchivedCompIndex, getSearchClient } from '../services/search';
import { buildAdminDashboardStats } from '../services/admin_dashboard_stats';
import { askEveryoneWhoLeft } from '../services/cancel_question';

@Resolver()
export class AdminResolver {
	@Authorized([Role.ADMIN])
	@Query(() => PaginatedUserAccountsForAdmin)
	async adminUserSearch(
		@Ctx() context: GraphQLContext,
		@Arg('pageArgs', () => PaginationArgsInput) pageArgs: PaginationArgsInput,
		@Arg('filters', () => AdminUserFiltersInput, {nullable: true}) filters?: AdminUserFiltersInput,
		@Arg('sort', () => AdminUserSortInput, {nullable: true}) sort?: AdminUserSortInput
	) {
		const search = adminUserSearchCondition(pageArgs.searchQuery);
		const conditions: any[] = [...(search ? [search] : []), ...adminUserFilterConditions(filters, new Date())];

		const where = conditions.length === 0 ? {} : conditions.length === 1 ? conditions[0] : {AND: conditions};

		// Explicit column sort replaces the admins-first default entirely: pinning staff to the
		// top would defeat "show me the oldest signups". A `last_seen_at` of null means the
		// account has never been seen, so it sorts as infinitely old (first when ascending).
		// The same holds for `last_solve_at` (never solved).
		let orderBy: any[] = [{admin: 'desc'}, {created_at: 'desc'}];
		if (sort) {
			const direction = sort.direction === 'asc' ? 'asc' : 'desc';
			if (sort.field === AdminUserSortField.last_seen_at || sort.field === AdminUserSortField.last_solve_at) {
				orderBy = [{[sort.field]: {sort: direction, nulls: direction === 'asc' ? 'first' : 'last'}}];
			} else {
				orderBy = [{created_at: direction}];
			}
			// Tie-breaker so rows with identical timestamps keep a stable order across pages.
			orderBy.push({id: 'asc'});
		}

		const requestInput: PaginatedRequestInput = {
			paginationArgs: pageArgs,
			tableName: 'userAccount',
			prismaPayload: {
				where,
				select: {
					id: true,
					username: true,
					email: true,
					first_name: true,
					last_name: true,
					verified: true,
					email_verified: true,
					created_at: true,
					last_solve_at: true,
					last_seen_at: true,
					last_platform: true,
					platforms_seen: true,
					// Provider and date only: the row also holds the linked email and Apple tokens.
					social_identities: {select: {provider: true, created_at: true}},
					join_country: true,
					join_ip: true,
					banned_forever: true,
					banned_until: true,
					is_pro: true,
					is_premium: true,
					pro_expires_at: true,
					premium_expires_at: true,
					iap_platform: true,
					iap_product_id: true,
					iap_cancellation_at: true,
					iap_billing_issue_at: true,
					iap_paused_until: true,
					iap_latest_event_at: true,
					revenuecat_user_id: true,
					admin: true,
					mod: true,
					integrations: true,
					pushTokens: {
						select: {
							platform: true,
						},
					},
					profile: {
						include: {
							pfp_image: true,
						},
					},
				},
				orderBy,
			},
		};

		return getPaginatedResponse<UserAccountForAdmin>(requestInput);
	}

	@Authorized([Role.ADMIN])
	@Query(() => UserAccountForAdmin)
	async getUserAccountForAdmin(@Ctx() context: GraphQLContext, @Arg('userId') userId: string) {
		const userForAdmin = await getUserAccountForAdmin(userId);

		if (!userForAdmin) {
			throw new GraphQLError(ErrorCode.NOT_FOUND);
		}

		return userForAdmin;
	}

	// Exports a user's sessions + timer solves as a Zkt-Timer JSON string (import-compatible
	// with parseZktTimerData). Used for data recovery: admin downloads a user's data and
	// hands them the file to re-import via Settings → Import.
	@Authorized([Role.ADMIN])
	@Query(() => String)
	async adminExportUserData(@Ctx() context: GraphQLContext, @Arg('userId') userId: string): Promise<string> {
		const { prisma } = context;
		const sessions = await prisma.session.findMany({ where: { user_id: userId } });
		const solves = await prisma.solve.findMany({ where: { user_id: userId, from_timer: true } });
		// A member's whole history leaving the server: the one read the log records.
		await recordAdminAction({
			actorId: context.user.id,
			action: 'user_data_export',
			targetUserId: userId,
			details: {sessions: sessions.length, solves: solves.length},
		});
		return JSON.stringify({ sessions, solves });
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => BanLog)
	async banUserAccount(@Ctx() context: GraphQLContext, @Arg('input') banInput: BanUserInput) {
		const admin = context.user;

		const {
			user_id: targetUserId,
			minutes,
			reason,
			delete_published_solves: deletePublishedSolves,
		} = banInput;

		const targetUser = await getUserByIdOrThrow404(targetUserId);

		if (await isUserBanned(targetUser, true)) {
			throw new GraphQLError(ErrorCode.FORBIDDEN, 'This user is already banned');
		}

		let forever = false;
		let min = -1;
		let res;
		if (minutes > 0) {
			min = minutes;
			res = await banUserAccountUntil(targetUser, minutes);
		} else {
			forever = true;
			res = await banUserAccountForever(targetUser);
		}

		if (deletePublishedSolves) {
			await deleteAllPublishedSolves(targetUser);
		}

		await resolveReportsOfUserId(context, targetUser.id);
		// Disconnect all sockets of banned user — prevent ghost users in lists,
		// and block real-time notification/chat flows.
		disconnectUserSockets(targetUser.id);
		const banLog = await createBanLog(admin, targetUser, reason, min, forever, res.banned_until);
		await recordAdminAction({
			actorId: admin.id,
			action: 'ban',
			targetUserId: targetUser.id,
			details: {reason, minutes: forever ? null : min, forever, delete_published_solves: !!deletePublishedSolves},
		});
		return banLog;
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => UserAccount)
	async unbanUserAccount(@Ctx() context: GraphQLContext, @Arg('userId') userId: string) {
		const targetUser = await getUserByIdOrThrow404(userId);

		await unbanUserAccount(targetUser);
		await deactivateAllBanLogs(userId);
		await recordAdminAction({actorId: context.user.id, action: 'unban', targetUserId: userId});

		return getUserById(userId);
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => UserAccount)
	async setVerifiedStatus(
		@Ctx() context: GraphQLContext,
		@Arg('userId') userId: string,
		@Arg('verified') verified: boolean
	) {
		const targetUser = await getUserByIdOrThrow404(userId);

		await updateUserAccountWithParams(targetUser.id, {
			verified,
		});
		await recordAdminAction({actorId: context.user.id, action: verified ? 'verify' : 'unverify', targetUserId: userId});

		return getUserById(userId);
	}

	// Grant/revoke the "mod" flag. A mod can ONLY manage ZKT competitions
	// (the /organizer pages + Role.MOD competition resolvers); every other
	// admin/moderation capability is Role.ADMIN-only. Only admins assign it.
	@Authorized([Role.ADMIN])
	@Mutation(() => UserAccount)
	async setModStatus(
		@Ctx() context: GraphQLContext,
		@Arg('userId') userId: string,
		@Arg('isMod') isMod: boolean
	) {
		const targetUser = await getUserByIdOrThrow404(userId);

		await updateUserAccountWithParams(targetUser.id, {
			mod: isMod,
		});
		await recordAdminAction({actorId: context.user.id, action: isMod ? 'mod_grant' : 'mod_revoke', targetUserId: userId});

		return getUserById(userId);
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => UserAccount)
	async setProStatus(
		@Ctx() context: GraphQLContext,
		@Arg('userId') userId: string,
		@Arg('isPro') isPro: boolean,
		@Arg('minutes', {nullable: true}) minutes?: number
	) {
		const targetUser = await getUserByIdWithSettings(userId);
		if (!targetUser) throw new Error('User not found');

		let pro_expires_at: Date | null = null;
		if (isPro && minutes && minutes > 0) {
			pro_expires_at = new Date(Date.now() + minutes * 60000);
		}

		await updateUserAccountWithParams(targetUser.id, {
			is_pro: isPro,
			pro_expires_at: isPro ? pro_expires_at : null,
		});
		await recordAdminAction({
			actorId: context.user.id,
			action: isPro ? 'pro_grant' : 'pro_revoke',
			targetUserId: targetUser.id,
			details: isPro ? {minutes: minutes && minutes > 0 ? minutes : null, expires_at: pro_expires_at} : null,
		});

		if (isPro) {
			try {
				const notification = new MembershipGrantedNotification(
					{user: targetUser, triggeringUser: context.user as unknown as UserAccount, sendEmail: false},
					'pro',
					pro_expires_at
				);
				await notification.send();
				await sendPushToUser(targetUser.id, notification.subject(), notification.inAppMessage(), {
					type: 'membership_granted',
					membershipType: 'pro',
				});
			} catch (error) {
				console.error('[MembershipNotification] Failed to send:', error);
			}
		}

		return getUserById(userId);
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => UserAccount)
	async setPremiumStatus(
		@Ctx() context: GraphQLContext,
		@Arg('userId') userId: string,
		@Arg('isPremium') isPremium: boolean,
		@Arg('minutes', {nullable: true}) minutes?: number
	) {
		const targetUser = await getUserByIdWithSettings(userId);
		if (!targetUser) throw new Error('User not found');

		let premium_expires_at: Date | null = null;
		if (isPremium && minutes && minutes > 0) {
			premium_expires_at = new Date(Date.now() + minutes * 60000);
		}

		await updateUserAccountWithParams(targetUser.id, {
			is_premium: isPremium,
			premium_expires_at: isPremium ? premium_expires_at : null,
			...(isPremium ? {is_pro: false, pro_expires_at: null} : {}),
		});
		await recordAdminAction({
			actorId: context.user.id,
			action: isPremium ? 'premium_grant' : 'premium_revoke',
			targetUserId: targetUser.id,
			details: isPremium ? {minutes: minutes && minutes > 0 ? minutes : null, expires_at: premium_expires_at} : null,
		});

		if (isPremium) {
			try {
				const notification = new MembershipGrantedNotification(
					{user: targetUser, triggeringUser: context.user as unknown as UserAccount, sendEmail: false},
					'premium',
					premium_expires_at
				);
				await notification.send();
				await sendPushToUser(targetUser.id, notification.subject(), notification.inAppMessage(), {
					type: 'membership_granted',
					membershipType: 'premium',
				});
			} catch (error) {
				console.error('[MembershipNotification] Failed to send:', error);
			}
		}

		return getUserById(userId);
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => UserAccount)
	async adminDeleteUserAccount(@Ctx() context: GraphQLContext, @Arg('userId') userId: string) {
		const targetUser = await getUserByIdOrThrow404(userId);
		// Named before the delete: afterwards the row the label comes from is gone, and the
		// log row keeps no foreign key to it.
		const label = auditLabelFor(targetUser);
		disconnectUserSockets(targetUser.id);
		await deleteAccountCompletely(targetUser);
		await recordAdminAction({
			actorId: context.user.id,
			action: 'account_delete',
			targetLabel: label,
			details: {user_id: targetUser.id, email: targetUser.email},
		});

		return targetUser;
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => AdminSendPushResult)
	async adminSendPushToUser(
		@Arg('userId') userId: string,
		@Arg('title') title: string,
		@Arg('body') body: string,
		@Ctx() context: GraphQLContext
	): Promise<AdminSendPushResult> {
		await getUserByIdOrThrow404(userId);
		await sendPushToUser(userId, title, body);
		await recordAdminAction({actorId: context.user.id, action: 'push_send', targetUserId: userId, details: {title, body}});
		return {success: true};
	}

	@Authorized([Role.ADMIN])
	@Query(() => AdminDashboardStats)
	async adminDashboardStats(): Promise<AdminDashboardStats> {
		return buildAdminDashboardStats();
	}

	/** Run once by hand after the release; new cancellations are asked by the webhook. */
	@Authorized([Role.ADMIN])
	@Mutation(() => Int)
	async adminAskMembersWhoLeft(): Promise<number> {
		return askEveryoneWhoLeft();
	}

	@Authorized([Role.ADMIN])
	@Query(() => WcaStats)
	async wcaStats(): Promise<WcaStats> {
		const prisma = getPrisma();
		const [
			totalUsers,
			wcaConnected,
			wcaWithId,
			wcaWithoutUserId,
			wcaRevoked,
			wcaBackfillPending,
			zktConnected,
			zktWithId,
			zktRevoked,
			bothConnected,
		] = await Promise.all([
			prisma.userAccount.count(),
			prisma.integration.count({where: {service_name: 'wca'}}),
			prisma.integration.count({where: {service_name: 'wca', wca_id: {not: null}}}),
			prisma.integration.count({where: {service_name: 'wca', wca_user_id: null}}),
			prisma.integration.count({where: {service_name: 'wca', revoked_at: {not: null}} as any}),
			prisma.integration.count({where: {service_name: 'wca', revoked_at: null, OR: [{wca_user_id: null}, {wca_id: null}]} as any}),
			prisma.integration.count({where: {service_name: 'zkt'}}),
			// A ZKT ID only exists after the member's first published result, so
			// this is "linked AND has competed", not "linked".
			prisma.integration.count({where: {service_name: 'zkt', zkt_id: {not: null}} as any}),
			prisma.integration.count({where: {service_name: 'zkt', revoked_at: {not: null}} as any}),
			prisma.userAccount.count({
				where: {
					AND: [
						{integrations: {some: {service_name: 'wca'}}},
						{integrations: {some: {service_name: 'zkt'}}},
					],
				},
			}),
		]);
		return {
			totalUsers,
			wcaConnected,
			wcaWithId,
			wcaWithoutId: wcaConnected - wcaWithId,
			wcaWithoutUserId,
			wcaRevoked,
			wcaBackfillPending,
			zktConnected,
			zktWithId,
			zktWithoutId: zktConnected - zktWithId,
			zktRevoked,
			bothConnected,
		};
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => BackfillResult)
	async backfillWcaIds(): Promise<BackfillResult> {
		// All current logic moved to WcaBackfillService (cron calls the same function).
		// Admin mutation kept for manual triggering — so even if "site_config wca_backfill_enabled=false"
		// is set, admin can still run it once.
		return await runWcaBackfill();
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => ZktBackfillResult)
	async backfillZktIds(): Promise<ZktBackfillResult> {
		// Same arrangement as backfillWcaIds: cron and this mutation call one
		// function, so an admin can run it now even with the site config switch off
		// (right after a competition is published, rather than waiting for 03:15).
		return await runZktBackfill();
	}

	/**
	 * DELETES and recalculates SolveMethodStep records for all smart cube solves, as a
	 * background job (server/services/method_steps_reindex.ts has the rules and why).
	 * Returns at once with the job's status; the panel polls methodStepsReindexStatus.
	 * Pressing it while a run is in progress (on any instance) returns that run's status
	 * instead of starting a second one.
	 */
	@Authorized([Role.ADMIN])
	@Mutation(() => MethodStepsBackfillResult)
	async reindexSmartCubeMethodSteps(): Promise<MethodStepsBackfillResult> {
		return startMethodStepsReindex();
	}

	@Authorized([Role.ADMIN])
	@Query(() => MethodStepsBackfillResult, {nullable: true})
	async methodStepsReindexStatus(): Promise<MethodStepsBackfillResult | null> {
		return getMethodStepsReindexStatus();
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => BulkArchiveResult)
	async bulkArchiveWcaCompetitions(
		@Arg('startDate') startDate: string,
		@Arg('endDate', {nullable: true}) endDate: string | undefined,
		@Arg('rateLimitMs', () => Int, {defaultValue: 1500}) rateLimitMs: number,
		@Arg('skipExisting', {defaultValue: true}) skipExisting: boolean,
	): Promise<BulkArchiveResult> {
		const prisma = getPrisma();
		const result: BulkArchiveResult = {
			total: 0,
			imported: 0,
			skipped: 0,
			failed: 0,
			lastProcessedId: undefined,
			failedIds: [],
		};

		// 1. Fetch competition list from WCA page by page
		const PER_PAGE = 100;
		const allComps: any[] = [];
		const baseUrl = 'https://www.worldcubeassociation.org/api/v0/competitions';
		const params: Record<string, any> = {
			start: startDate,
			sort: 'start_date',
			per_page: PER_PAGE,
		};
		if (endDate) params.end = endDate;

		let page = 1;
		while (true) {
			try {
				const res = await axios.get(baseUrl, {
					params: {...params, page},
					timeout: 20000,
				});
				const data: any[] = res.data || [];
				if (data.length === 0) break;
				allComps.push(...data.filter((c) => !c.cancelled_at));
				if (data.length < PER_PAGE) break;
				page++;
				await sleep(500); // polite wait between pages
			} catch (err: any) {
				console.error('[BulkArchive] list fetch failed', err?.message);
				break;
			}
		}

		result.total = allComps.length;
		console.log(`[BulkArchive] ${result.total} comp(s) found, starting import...`);

		// 2. Fetch existing archives at once (for skipExisting)
		const existingIds = new Set<string>();
		if (skipExisting) {
			const existing = await prisma.archivedWcaCompetition.findMany({
				where: {id: {in: allComps.map((c) => c.id)}},
				select: {id: true},
			});
			existing.forEach((e) => existingIds.add(e.id));
		}

		// 3. Archive one by one, with rate-limiting
		for (const comp of allComps) {
			result.lastProcessedId = comp.id;

			if (skipExisting && existingIds.has(comp.id)) {
				result.skipped++;
				continue;
			}

			const archiveResult = await archiveCompetition(comp.id, {
				name: comp.name,
				start_date: comp.start_date ? new Date(comp.start_date + 'T00:00:00Z') : undefined,
				end_date: comp.end_date ? new Date(comp.end_date + 'T00:00:00Z') : undefined,
				country_iso2: comp.country_iso2 || null,
				city: comp.city || null,
			}, undefined, {onlyIfFinished: true});

			if (archiveResult.success) {
				result.imported++;
				if (result.imported % 50 === 0) {
					console.log(`[BulkArchive] ${result.imported}/${result.total} imported...`);
				}
			} else if (archiveResult.error === 'not_finished') {
				// Upcoming/active comps aren't archived — their registration list is
				// still changing, so they're read live instead. Not a failure.
				result.skipped++;
			} else {
				result.failed++;
				result.failedIds.push(comp.id);
			}

			await sleep(rateLimitMs);
		}

		console.log(`[BulkArchive] Done.`, result);
		return result;
	}

	@Authorized([Role.ADMIN])
	@Mutation(() => ReindexESResult)
	async reindexArchivedCompsToES(): Promise<ReindexESResult> {
		const prisma = getPrisma();
		const client = getSearchClient();
		if (!client) {
			throw new Error('ES client not initialized');
		}

		// Create index if it doesn't exist (with mappings)
		await bootstrapArchivedCompIndex();

		const result: ReindexESResult = {total: 0, indexed: 0, failed: 0};
		const BATCH_SIZE = 100;
		let cursor: string | undefined;

		while (true) {
			const batch: any[] = await prisma.archivedWcaCompetition.findMany({
				take: BATCH_SIZE,
				...(cursor ? {skip: 1, cursor: {id: cursor}} : {}),
				orderBy: {id: 'asc'},
				select: {
					id: true,
					name: true,
					start_date: true,
					end_date: true,
					country_iso2: true,
					city: true,
					wcif_data: true,
				},
			});
			if (batch.length === 0) break;

			result.total += batch.length;

			const body: any[] = [];
			for (const arc of batch) {
				const persons = Array.isArray(arc.wcif_data?.persons) ? arc.wcif_data.persons : [];
				const competitors = persons
					.filter((p: any) => p?.registration?.status === 'accepted')
					.map((p: any) => ({wca_id: p.wcaId || null, name: p.name || ''}));
				const eventIds = Array.isArray(arc.wcif_data?.events)
					? arc.wcif_data.events.map((e: any) => e.id).filter(Boolean)
					: [];

				body.push({index: {_index: ARCHIVED_COMP_INDEX, _id: arc.id}});
				body.push({
					id: arc.id,
					name: arc.name,
					start_date: arc.start_date,
					end_date: arc.end_date,
					country_iso2: arc.country_iso2,
					city: arc.city,
					event_ids: eventIds,
					competitors,
				});
			}

			try {
				const resp: any = await client.bulk({body});
				const items: any[] = resp?.body?.items || resp?.items || [];
				if (items.length > 0) {
					for (const item of items) {
						if (item.index?.error) result.failed++;
						else result.indexed++;
					}
				} else {
					result.indexed += batch.length;
				}
			} catch (e: any) {
				console.error('[ReindexES] bulk failed', e?.message);
				result.failed += batch.length;
			}

			cursor = batch[batch.length - 1].id;
			if (batch.length < BATCH_SIZE) break;
		}

		console.log('[ReindexES] Done.', result);
		return result;
	}
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
