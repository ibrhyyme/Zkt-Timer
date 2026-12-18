import { Arg, Authorized, Ctx, FieldResolver, Mutation, Query, Resolver, Root, Int, Float } from 'type-graphql';
import { GraphQLContext } from '../@types/interfaces/server.interface';
import { Role } from '../middlewares/auth';
import {
	DeletedRecords,
	DeviceMoveResult,
	OtherDeviceSolves,
	Solve,
	SolveInput,
	SolveReplayData,
} from '../schemas/Solve.schema';
import { bulkCreateSolves, createSolve, updateSolve } from '../models/solve';
import { getSolveSteps, bucketHasMethodSteps } from '../util/solve/solve_method';
import { createSolveMethodSteps, replaceSolveMethodSteps } from '../models/solve_method_step';
import { generateUUID } from '../../shared/code';
import { logger } from '../services/logger';
import { updateUserAccountWithParams } from '../models/user_account';
import { GraphQLVoid } from 'graphql-scalars';
import GraphQLError from '../util/graphql_error';
import { ErrorCode } from '../constants/errors';
import { parseSmartTurns } from '../../shared/smart_cube/parse_turns';
import {
	invalidSolveTimeFields,
	solveFingerprint,
	SOLVE_DELETED_I18N_KEY,
	SOLVE_SESSION_MISSING_I18N_KEY,
} from '../../shared/solve';
import { findTombstoned, isTombstoned, listDeletedSince, tombstoneWrites } from '../models/deleted_record';
import { isPro, isProEnabled } from '../lib/pro';
import { resolveOwnedLinks } from '../util/solve_links';
import { SYNC_SOLVE_SCALARS } from '../util/solve/sync_select';
import { encodeStepSummary } from '../../shared/util/solve/step_summary';
import { isValidGyroPayload } from '../../shared/smart_cube/gyro_codec';
import { checkRateLimit } from '../services/rate_limit';
import { extractIp } from '../util/request';
import {
	cleanDeviceId,
	DEVICE_MOVE_INTERVAL_DAYS,
	deviceScopeWhere,
	nextDeviceMoveAt,
	restoreIsDeviceScoped,
} from '../util/device_scope';

function getSolvesByUserId(context: GraphQLContext, userId: string) {
	const { prisma } = context;

	return prisma.solve.findMany({
		where: {
			user_id: userId,
		},
	});
}

// Reject solve times that cannot be stored (non-finite, or negative other than the DNF
// sentinel) before they reach the DB and corrupt stats aggregation. The rule itself lives
// in shared/solve.ts so the client filters on exactly what the server rejects on.
function assertValidSolveTimes(input: Partial<SolveInput>) {
	const invalid = invalidSolveTimeFields(input);
	if (invalid.length) {
		throw new GraphQLError(ErrorCode.BAD_INPUT, `Invalid solve ${invalid[0]}`);
	}
}

/** A raw gyro stream past this is dropped: about 25 minutes at a GAN i4's 11 Hz. */
const MAX_SMART_GYRO_CHARS = 250_000;
/** Detected rotations are a few bytes each; anything near this is not from the detector. */
const MAX_SMART_ROTATIONS_CHARS = 20_000;

/**
 * The gyro fields (smart_rotations, smart_gyro) are smart cube reconstruction, a Pro feature
 * like the turns. Same rule as the Pro role: with Pro switched off everyone has it. A stream
 * that does not decode, or is too large to be a solve, is dropped rather than stored.
 */
function gateGyroFields(input: Partial<SolveInput>, user: any): void {
	const allowed = !!input.is_smart_cube && (!isProEnabled() || isPro(user));
	if (!allowed) {
		input.smart_rotations = null;
		input.smart_gyro = null;
		return;
	}
	if (input.smart_rotations != null && input.smart_rotations.length > MAX_SMART_ROTATIONS_CHARS) {
		input.smart_rotations = null;
	}
	if (input.smart_gyro != null && !isValidGyroPayload(input.smart_gyro, MAX_SMART_GYRO_CHARS)) {
		input.smart_gyro = null;
	}
}

/**
 * The caller's stored solve, answered to a create that had already landed on an earlier
 * attempt. With its steps: the client applies the answer to its local row, and a row
 * without them would read as "no steps" and wipe the ones already on the device.
 */
function findOwnSolveWithSteps(context: GraphQLContext, userId: string, id: string) {
	return context.prisma.solve.findFirst({
		where: { id, user_id: userId },
		include: { solve_method_steps: { orderBy: { step_index: 'asc' } } },
	});
}

/**
 * Where a solve goes whose session was deleted on another device before the solve arrived:
 * the user's main session, or else the first one. The solve is new data the user made and
 * outlives the session; putting the session back instead is what undid deletions.
 */
async function fallbackSessionId(context: GraphQLContext, userId: string): Promise<string | null> {
	const { prisma } = context;
	const setting = await prisma.setting.findUnique({ where: { user_id: userId }, select: { session_id: true } });
	if (setting?.session_id) {
		const main = await prisma.session.findFirst({
			where: { id: setting.session_id, user_id: userId },
			select: { id: true },
		});
		if (main) return main.id;
	}
	const first = await prisma.session.findFirst({
		where: { user_id: userId },
		orderBy: [{ order: 'asc' }, { created_at: 'desc' }],
		select: { id: true },
	});
	return first?.id || null;
}

@Resolver()
export class SolveResolver {
	@Authorized([Role.LOGGED_IN, Role.PRO])
	@Query(() => [Solve])
	async solves(
		@Ctx() context: GraphQLContext,
		@Arg('take', () => Int, { nullable: true }) take?: number,
		@Arg('skip', () => Int, { nullable: true }) skip?: number
	) {
		const { prisma } = context;

		return prisma.solve.findMany({
			where: {
				user_id: context.user.id,
			},
			select: {
				// Shared by the three sync reads (server/util/solve/sync_select.ts)
				...SYNC_SOLVE_SCALARS,
				// step_index is a single counter across the whole solve (cross, f2l parent,
				// each F2L sub-step, oll, pll) — without this the DB returns the relation in
				// no guaranteed order, and the client showed OLL/PLL before F2L.
				solve_method_steps: { orderBy: { step_index: 'asc' } },
			},
			// Deterministic tie-break: created_at alone is not unique (a bulk import
			// writes thousands of rows within the same instant), so paging by it
			// would drop or repeat rows between pages.
			orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
			...(take ? { take } : {}),
			...(skip ? { skip } : {}),
		});
	}

	// Recovery read: returns the caller's OWN solves, gated [LOGGED_IN] (NOT Pro).
	// Basic users write to the server (canWriteSync) but READ is Pro-gated (`solves`),
	// so a wiped local IndexedDB shows empty even though the data is safe on the
	// server. This lets the client repopulate local from the server when it is empty
	// (see client init.ts recoverBasicDataFromServer). `solves` stays Pro-gated so
	// the live cross-device sync experience remains a Pro feature; this is the narrow
	// recovery door only.
	//
	// For Basic it is also scoped to the device asking (server/util/device_scope.ts): that
	// device's solves plus every untagged one. Signing out and in again used to hand a Basic
	// account the history of all its devices, which is what Pro sells.
	@Authorized([Role.LOGGED_IN])
	@Query(() => [Solve])
	async recoverMySolves(
		@Ctx() context: GraphQLContext,
		@Arg('take', () => Int, { nullable: true }) take?: number,
		@Arg('skip', () => Int, { nullable: true }) skip?: number,
		@Arg('deviceId', { nullable: true }) deviceId?: string
	) {
		const { prisma } = context;
		const scoped = restoreIsDeviceScoped(isProEnabled(), isPro(context.user));

		// The step breakdown IS the smart cube analysis, which is sold as Pro. This door is
		// open to every logged-in user, so without this a Basic account (one whose Pro
		// lapsed, since Basic solves never get steps written in the first place) would be
		// handed that analysis back through the recovery path. Same rule as Role.PRO in the
		// auth middleware: with Pro switched off globally, everyone gets everything.
		// Leaving the steps out also shrinks by far the largest response the app asks for.
		const includeMethodSteps = !isProEnabled() || isPro(context.user);

		return prisma.solve.findMany({
			where: {
				user_id: context.user.id,
				...(scoped ? deviceScopeWhere(cleanDeviceId(deviceId)) : {}),
			},
			select: {
				// Shared by the three sync reads (server/util/solve/sync_select.ts)
				...SYNC_SOLVE_SCALARS,
				// step_index is a single counter across the whole solve (cross, f2l parent,
				// each F2L sub-step, oll, pll) — without this the DB returns the relation in
				// no guaranteed order, and the client showed OLL/PLL before F2L.
				...(includeMethodSteps
					? { solve_method_steps: { orderBy: { step_index: 'asc' as const } } }
					: {}),
			},
			// Deterministic tie-break: created_at alone is not unique (a bulk import
			// writes thousands of rows within the same instant), so paging by it
			// would drop or repeat rows between pages.
			orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
			...(take ? { take } : {}),
			...(skip ? { skip } : {}),
		});
	}

	@Authorized([Role.LOGGED_IN, Role.PRO])
	@Query(() => [Solve])
	async solvesByIds(
		@Ctx() context: GraphQLContext,
		@Arg('ids', () => [String], { validate: false }) ids: string[]
	) {
		const { prisma } = context;

		if (!ids?.length) return [];

		return prisma.solve.findMany({
			where: {
				user_id: context.user.id,
				id: { in: ids },
			},
			select: {
				// Shared by the three sync reads (server/util/solve/sync_select.ts)
				...SYNC_SOLVE_SCALARS,
				// step_index is a single counter across the whole solve (cross, f2l parent,
				// each F2L sub-step, oll, pll) — without this the DB returns the relation in
				// no guaranteed order, and the client showed OLL/PLL before F2L.
				solve_method_steps: { orderBy: { step_index: 'asc' } },
			},
		});
	}

	/**
	 * The raw gyro stream of a solve and the owner's verdict on its reconstruction, for the solve
	 * detail. Its own query so no list or sync read ever carries the stream.
	 *
	 * Answered to the owner, and to anyone opening the solve through its share link: a shared
	 * replay is there so others see how the solve was done, and the cube's real motion is part
	 * of that. For them the share code is the key, as on solveByShareCode; an id alone opens
	 * nothing, and the verdict stays the owner's (null).
	 *
	 * Pro: the viewer's or the owner's, the rule the analysis follows on screen (client/lib/pro.ts
	 * canSeeSmartAnalysis). A Pro member's shared solve plays for a Basic or signed-out viewer
	 * too; a Basic or lapsed owner's does not, so sharing your own solve unlocks nothing. Checked
	 * here with expiry, which the client cannot see. With Pro switched off everyone gets it.
	 */
	@Query(() => SolveReplayData, { nullable: true })
	async solveReplayData(
		@Ctx() context: GraphQLContext,
		@Arg('id') id: string,
		@Arg('shareCode', { nullable: true }) shareCode?: string
	): Promise<SolveReplayData | null> {
		const { user } = context;
		const solve = await context.prisma.solve.findUnique({
			where: { id },
			select: {
				user_id: true,
				share_code: true,
				smart_gyro: true,
				reconstruction_vote: true,
				user: { select: { is_pro: true, is_premium: true, pro_expires_at: true, premium_expires_at: true } },
			},
		});
		if (!solve) return null;
		if (isProEnabled() && !isPro(user) && !isPro(solve.user as any)) return null;
		if (user && solve.user_id === user.id) {
			return { smart_gyro: solve.smart_gyro, reconstruction_vote: solve.reconstruction_vote, is_owner: true };
		}
		if (!shareCode || solve.share_code !== shareCode) return null;
		// A public read of up to MAX_SMART_GYRO_CHARS, so throttled per IP like the shared solve
		// itself. Over the limit the replay keeps its square frames; no error reaches the page.
		const ip = extractIp(context.req);
		if (ip) {
			const limit = await checkRateLimit(`solve_replay:ip:${ip}`, 60, 60, { failOpen: true });
			if (!limit.allowed) return null;
		}
		return { smart_gyro: solve.smart_gyro, reconstruction_vote: null, is_owner: false };
	}

	/**
	 * The owner marks the gyro reconstruction right (1) or wrong (-1); 0 takes the mark back.
	 * Only a solve with a reconstruction to judge, so the export of wrong ones holds real cases.
	 */
	@Authorized([Role.LOGGED_IN])
	@Mutation(() => Boolean)
	async voteReconstruction(
		@Ctx() context: GraphQLContext,
		@Arg('id') id: string,
		@Arg('vote', () => Int) vote: number
	): Promise<boolean> {
		if (vote !== 1 && vote !== -1 && vote !== 0) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Invalid vote');
		}
		const result = await context.prisma.solve.updateMany({
			where: { id, user_id: context.user.id, smart_rotations: { not: null } },
			data: { reconstruction_vote: vote === 0 ? null : vote },
		});
		return result.count > 0;
	}

	// Lightweight: returns only the user's solve IDs (no content) so the client can
	// compute the backfill diff (local IDs minus server IDs) without exposing solve data
	// to non-Pro users. READ of full solves stays Pro-gated.
	@Authorized([Role.LOGGED_IN])
	@Query(() => [String])
	async mySolveIds(@Ctx() context: GraphQLContext): Promise<string[]> {
		const { prisma, user } = context;
		const solves = await prisma.solve.findMany({
			where: { user_id: user.id },
			select: { id: true },
		});
		return solves.map((s) => s.id);
	}

	// Ids of solves and sessions the caller deleted (from any device) after `since`, so a
	// device can drop its own copies before it reconciles or uploads anything. Ids only, so
	// gated like mySolveIds; the client applies it only where history is read (Pro).
	@Authorized([Role.LOGGED_IN])
	@Query(() => DeletedRecords)
	async myDeletedRecords(
		@Ctx() context: GraphQLContext,
		@Arg('since', () => Float, { nullable: true }) since?: number
	): Promise<DeletedRecords> {
		return listDeletedSince(context.prisma, context.user.id, since ?? null);
	}

	/**
	 * How many of the caller's solves were made on other devices, i.e. are not brought to this
	 * one by a Basic restore. Untagged solves are not counted: every device already has them.
	 * A count only, no content, so it is open to every signed-in user like mySolveIds.
	 */
	@Authorized([Role.LOGGED_IN])
	@Query(() => OtherDeviceSolves)
	async otherDeviceSolves(
		@Ctx() context: GraphQLContext,
		@Arg('deviceId') deviceId: string
	): Promise<OtherDeviceSolves> {
		const { prisma, user } = context;
		const id = cleanDeviceId(deviceId);
		const [count, account] = await Promise.all([
			prisma.solve.count({
				where: {
					user_id: user.id,
					AND: [{ device_id: { not: null } }, ...(id ? [{ device_id: { not: id } }] : [])],
				},
			}),
			prisma.userAccount.findUnique({ where: { id: user.id }, select: { last_device_move_at: true } }),
		]);
		return { count, next_move_at: nextDeviceMoveAt(account?.last_device_move_at) };
	}

	/**
	 * "Buraya taşı": the solves the caller made on other devices are tagged with this device, so
	 * a Basic restore here brings them. Moved, not copied, and nothing is deleted: the other
	 * device keeps what it holds locally, and untagged solves stay untagged (visible everywhere).
	 *
	 * Once per DEVICE_MOVE_INTERVAL_DAYS: moving back and forth would be manual sync, which is Pro.
	 * The interval is claimed with a conditional update in the same transaction as the move, so
	 * two requests at once cannot both pass.
	 */
	@Authorized([Role.LOGGED_IN])
	@Mutation(() => DeviceMoveResult)
	async moveSolvesToThisDevice(
		@Ctx() context: GraphQLContext,
		@Arg('deviceId') deviceId: string
	): Promise<DeviceMoveResult> {
		const { prisma, user } = context;
		const id = cleanDeviceId(deviceId);
		// Moving onto no device would untag the solves and show them everywhere.
		if (!id) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Invalid device id');
		}

		const elsewhere = {
			user_id: user.id,
			AND: [{ device_id: { not: null } }, { device_id: { not: id } }],
		};
		const now = new Date();
		const cutoff = new Date(now.getTime() - DEVICE_MOVE_INTERVAL_DAYS * 24 * 60 * 60 * 1000);

		const moved = await prisma.$transaction(async (tx) => {
			// Nothing to move does not use up the interval.
			if (!(await tx.solve.count({ where: elsewhere }))) return 0;
			const claimed = await tx.userAccount.updateMany({
				where: {
					id: user.id,
					OR: [{ last_device_move_at: null }, { last_device_move_at: { lte: cutoff } }],
				},
				data: { last_device_move_at: now },
			});
			if (!claimed.count) return null;
			return (await tx.solve.updateMany({ where: elsewhere, data: { device_id: id } })).count;
		});

		if (moved === null) {
			const account = await prisma.userAccount.findUnique({
				where: { id: user.id },
				select: { last_device_move_at: true },
			});
			return { ok: false, moved: 0, next_move_at: nextDeviceMoveAt(account?.last_device_move_at, now) };
		}
		logger.info('Moved solves to one device', { userId: user.id, moved });
		return { ok: true, moved, next_move_at: moved ? nextDeviceMoveAt(now, now) : null };
	}

	// Content fingerprints of the caller's own solves, used by the importer to skip
	// rows that are already stored. Import gives every parsed row a fresh id, so an
	// id-based check (mySolveIds above) cannot recognise a re-imported backup — that
	// blind spot is how an account ended up with 114k rows for 39k real solves.
	//
	// Deliberately not derived from `mySolveIds`: this returns no ids and no notes,
	// only the three fields the fingerprint needs, so a Basic user can run the check
	// without the Pro-gated read of full solve content being opened up.
	@Authorized([Role.LOGGED_IN])
	@Query(() => [String])
	async mySolveFingerprints(@Ctx() context: GraphQLContext): Promise<string[]> {
		const { prisma, user } = context;
		const solves = await prisma.solve.findMany({
			where: { user_id: user.id },
			select: { time: true, scramble: true, started_at: true },
		});
		return solves.map((s) => solveFingerprint(s));
	}

	@Authorized([Role.LOGGED_IN])
	@Mutation(() => Solve)
	async createSolve(@Ctx() context: GraphQLContext, @Arg('input') input: SolveInput) {
		const { user } = context;

		assertValidSolveTimes(input);
		// Corrected, never refused: a bad tag only leaves the solve visible on every device.
		input.device_id = cleanDeviceId(input.device_id);

		// Deleted on some device: a device that has not caught up is putting it back.
		if (input.id && (await isTombstoned(context.prisma, user.id, 'solve', input.id))) {
			throw new GraphQLError(ErrorCode.NOT_FOUND, 'Solve was deleted', {
				i18nKey: SOLVE_DELETED_I18N_KEY,
			});
		}

		input.bulk = false;
		// cube_type='wca' requires subset (cube-subset-bucket rule) — defense in depth
		if (input.cube_type === 'wca' && !input.scramble_subset) {
			input.scramble_subset = '333';
		}

		// The session has to be the caller's. Without this check a solve could be attached to
		// someone else's session, and a session that does not exist surfaced as a Prisma
		// foreign key failure, which formatError reports as INTERNAL_SERVER_ERROR. The offline
		// queue could not tell that apart from any other fault and retried it for ever; with
		// the i18nKey it knows to send the session first. (Trainer solves carry no session:
		// sanitizeSolve clears it.)
		if (input.session_id && !input.trainer_name) {
			const ownsSession = await context.prisma.session.findFirst({
				where: { id: input.session_id, user_id: user.id },
				select: { id: true },
			});
			if (!ownsSession) {
				// Stored on an earlier attempt, before its session went away: that attempt counts.
				if (input.id) {
					const existing = await findOwnSolveWithSteps(context, user.id, input.id);
					if (existing) return existing;
				}
				// The session was deleted (on another device): the solve moves to the main
				// session, and the answer carries the session it landed in. Any other missing
				// session has simply not arrived yet; the queue sends it first.
				const fallback = (await isTombstoned(context.prisma, user.id, 'session', input.session_id))
					? await fallbackSessionId(context, user.id)
					: null;
				if (!fallback) {
					throw new GraphQLError(ErrorCode.NOT_FOUND, 'Session not found', {
						i18nKey: SOLVE_SESSION_MISSING_I18N_KEY,
					});
				}
				input.session_id = fallback;
			}
		}

		// A smart cube that connected without a connection sends its BLE identifier here, not
		// the device row's id, and nothing checked whose device a value named. Stored as is it
		// failed the foreign key, which the offline queue retried for ever. Corrected in place,
		// never refused (server/util/solve/smart_device_link.ts). The physical cube link
		// (cube_id) is checked in the same pass: the caller's cube of this puzzle, or null
		// (server/util/solve_links.ts).
		await resolveOwnedLinks(context.prisma, user.id, [input], 'createSolve');

		gateGyroFields(input, user);

		let createdSolve;
		try {
			createdSolve = await createSolve(user, input);
		} catch (e: any) {
			// A queued solve that already landed on an earlier attempt comes back as a unique
			// violation. The row is there, so this is a success and not a failure. Reporting
			// it as an error is what made the client retry it and eventually throw away a
			// solve that had in fact been saved all along.
			if (e?.code === 'P2002' && input.id) {
				const existing = await findOwnSolveWithSteps(context, user.id, input.id);
				if (existing) return existing;
			}
			throw e;
		}

		if (input.smart_turns) {
			// Pro gating: free user sends null smart_turns (client side).
			// Defensively check server too — prevent malicious bypass.
			const userIsPro = !!(user && ((user as any).is_pro || (user as any).is_premium));

			// The virtual cube records its moves for everyone, matching cstimer, where
			// reconstruction has never been a paid feature. Smart cube reconstruction
			// stays behind Pro.
			//
			// Note the outer condition used to also require is_smart_cube, which meant
			// smart_turns arriving with neither flag set was written to the database
			// with no check at all. Keying on the turns themselves closes that.
			const allowed = input.is_virtual_cube || (input.is_smart_cube && userIsPro);

			if (allowed) {
				try {
					const turns = parseSmartTurns(input.smart_turns);
					// Break the solve down with the method the user is solving with. A client
					// that sends none (virtual cube, older app versions) gets the method
					// detected from the solve itself, the same as the app's own default
					// setting: 'cfop' here would mislabel every Roux and ZZ solve.
					// A 2x2 (or a virtual cube of another size) keeps its moves, with no
					// breakdown: the method engines are 3x3 ones.
					const steps = bucketHasMethodSteps(input.cube_type, input.scramble_subset)
						? getSolveSteps(turns, input.scramble, input.analysis_method || 'auto', undefined, {
							endedSolved: !input.dnf,
						})
						: null;
					// null: the engine failed on these moves. The solve stays as it is, with no
					// breakdown, exactly as when the engine used to hand back an empty one.
					const methodStepsData = steps ? await createSolveMethodSteps(createdSolve, steps) : [];
					(createdSolve as any).solve_method_steps = methodStepsData.map((s) => ({
						...s,
						created_at: new Date(),
					}));
				} catch (e) {
					logger.warn('Failed to create solve method steps', {
						error: e,
					});
					await updateSolve(createdSolve.id, {
						is_smart_cube: false,
					});
					// Notify client of downgrade — otherwise client remains is_smart_cube=true
					(createdSolve as any).is_smart_cube = false;
					(createdSolve as any).solve_method_steps = [];
				}
			} else {
				// Turns arrived without an origin that is allowed to keep them: a free
				// user's smart cube solve, or a solve claiming neither origin. Clear.
				await updateSolve(createdSolve.id, { smart_turns: null });
				(createdSolve as any).smart_turns = null;
			}
		}

		await updateUserAccountWithParams(user.id, {
			last_solve_at: new Date(),
		});

		return createdSolve;
	}

	@Authorized([Role.LOGGED_IN])
	@Mutation(() => GraphQLVoid)
	async deleteAllSolvesInSession(@Ctx() context: GraphQLContext, @Arg('sessionId') sessionId: string) {
		const { prisma, user } = context;

		const session = await prisma.session.findFirst({
			where: {
				id: sessionId,
				user_id: user.id,
			},
		});

		if (!session) {
			throw new GraphQLError(ErrorCode.NOT_FOUND, 'Session not found');
		}

		const where = { session_id: sessionId, user_id: user.id };
		const ids = (await prisma.solve.findMany({ where, select: { id: true } })).map((s) => s.id);
		await prisma.$transaction([...tombstoneWrites(prisma, user.id, 'solve', ids), prisma.solve.deleteMany({ where })]);

		await updateUserAccountWithParams(user.id, {
			last_solve_at: new Date(),
		});
	}

	@Authorized([Role.LOGGED_IN])
	@Mutation(() => Boolean)
	async deleteSolves(@Ctx() context: GraphQLContext, @Arg('ids', () => [String], { validate: false }) ids: string[]) {
		const { prisma, user } = context;

		// Every requested id is recorded, also one the server does not have yet: a create still
		// on its way from the deleting device must not land after its own delete.
		await prisma.$transaction([
			...tombstoneWrites(prisma, user.id, 'solve', ids || []),
			prisma.solve.deleteMany({
				where: {
					id: {
						in: ids,
					},
					user_id: user.id,
				},
			}),
		]);

		await updateUserAccountWithParams(user.id, {
			last_solve_at: new Date(),
		});

		return true;
	}

	@Authorized([Role.LOGGED_IN])
	@Mutation(() => GraphQLVoid)
	async bulkCreateSolves(@Ctx() context: GraphQLContext, @Arg('solves', () => [SolveInput]) solves: SolveInput[]) {
		const { user } = context;

		// Validation
		if (!solves || !solves.length) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Must include at least one solve');
		}

		if (solves.length > 500) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, 'Cannot import more than 500 solves per request');
		}

		// One unstorable row must not cost the caller the other 499. This path carries whole
		// backups and the app's own launch-time backfill, so rejecting the batch stranded
		// every good solve travelling with a bad one, and the client, which re-derives what
		// is missing on every launch, retried the same doomed batch forever.
		// A row that names a session the caller does not own is set aside the same way. It used
		// to hit the foreign key and take the whole chunk down with it; the launch-time
		// backfill then re-sent that same chunk on every start, so one solve whose session had
		// gone missing kept up to 499 others off the server indefinitely. Ownership is checked
		// too, not just existence, so a solve cannot be hung on someone else's session.
		const ownedSessionIds = new Set(
			(
				await context.prisma.session.findMany({
					where: { user_id: user.id },
					select: { id: true },
				})
			).map((s) => s.id)
		);

		// Solves deleted on some device are passed over without a word: this is the path a
		// device that has not caught up (launch backfill, Basic to Pro migration) used to put
		// them back through. Not a rejection, so a batch made only of them is no error either.
		const tombstoned = await findTombstoned(
			context.prisma,
			user.id,
			'solve',
			solves.map((s) => s?.id).filter(Boolean)
		);
		if (tombstoned.size) {
			logger.info('Skipped deleted solves during bulk create', { userId: user.id, count: tombstoned.size });
			solves = solves.filter((s) => !s?.id || !tombstoned.has(s.id));
			if (!solves.length) return;
		}

		const accepted: SolveInput[] = [];
		const rejected: { id?: string; fields: string[] }[] = [];
		for (const solve of solves) {
			const invalid = invalidSolveTimeFields(solve);
			// Trainer solves carry no session (sanitizeSolve clears it)
			if (solve.session_id && !solve.trainer_name && !ownedSessionIds.has(solve.session_id)) {
				invalid.push('session_id');
			}
			if (invalid.length) {
				rejected.push({ id: solve.id, fields: invalid });
			} else {
				accepted.push(solve);
			}
		}

		if (rejected.length) {
			logger.warn('Rejected unstorable solves during bulk import', {
				userId: user.id,
				rejectedCount: rejected.length,
				acceptedCount: accepted.length,
				rejected: rejected.slice(0, 20),
			});
		}

		// Nothing storable at all is a genuine bad request, not a partial success.
		if (!accepted.length) {
			throw new GraphQLError(ErrorCode.BAD_INPUT, `Invalid solve ${rejected[0].fields[0]}`);
		}

		// Ids are assigned here rather than inside the model so the smart cube pass below
		// knows which rows it is writing steps for.
		accepted.forEach((s) => {
			if (!s.id) s.id = generateUUID();
		});

		// The device link is corrected before the insert, not checked by it. createMany is a
		// single statement, so one row naming a device row that is not there (the BLE
		// identifier a cube connected offline records, an empty value, another account's
		// device) failed the foreign key for the whole chunk, and the launch backfill sent the
		// same chunk again on every start. One query for the whole batch.
		// cube_id has no foreign key, but the same pass keeps it to the caller's own cubes of
		// the right puzzle (server/util/solve_links.ts). One more query, not one per row.
		await resolveOwnedLinks(context.prisma, user.id, accepted, 'bulkCreateSolves');

		// Same rules as createSolve for the gyro fields and the device tag.
		for (const s of accepted) {
			gateGyroFields(s, user);
			s.device_id = cleanDeviceId(s.device_id);
		}

		// Use existing model function
		await bulkCreateSolves(user, accepted);

		// skipDuplicates passes over an id that already exists, including one that belongs to
		// another account. The steps pass below deletes and rewrites steps by solve id, so it
		// must only ever touch the caller's own rows.
		const ownedIds = new Set(
			(
				await context.prisma.solve.findMany({
					where: { id: { in: accepted.map((s) => s.id) }, user_id: user.id },
					select: { id: true },
				})
			).map((s) => s.id)
		);

		// Smart cube solves arrive through this path too, not just manual imports: the app
		// migrates locally held solves to the server in chunks. Until this ran, those solves
		// kept their moves but never got an analysis, so cross time, turn count and the phase
		// breakdown came out empty on every device — and nothing in the logs said so, because
		// an empty step list is not an error anywhere in the chain.
		const userIsPro = !!(user && ((user as any).is_pro || (user as any).is_premium));
		{
			// `accepted`, not `solves`: a rejected row has no solve to hang steps off.
			for (const input of accepted) {
				if (!input.smart_turns) continue;
				if (!ownedIds.has(input.id)) continue;
				// Same rule as the single-solve path: virtual cube solves are analysed
				// for everyone, smart cube solves only for Pro. Without the virtual
				// clause a free user's migrated virtual solves would keep their moves
				// but never get a breakdown, which is the exact silent gap this loop
				// was added to close for smart cubes.
				if (!((input as any).is_virtual_cube || (input.is_smart_cube && userIsPro))) continue;
				// Same 3x3-only rule as the single-solve path.
				if (!bucketHasMethodSteps(input.cube_type, input.scramble_subset)) continue;
				try {
					const turns = parseSmartTurns(input.smart_turns);
					if (!turns.length) continue;
					// Bulk rows (backfill, migration, transfer) carry no method: detect it.
					const steps = getSolveSteps(turns, input.scramble, (input as any).analysis_method || 'auto', undefined, {
						endedSolved: !input.dnf,
					});
					// The engine failed on these moves: keep whatever steps the solve already has.
					if (!steps) continue;
					// Idempotent: re-importing the same solve must not stack duplicate steps.
					await replaceSolveMethodSteps({ id: input.id }, steps);
				} catch (e) {
					// One unreadable solve must not cost the caller the whole chunk.
					logger.warn('Failed to create solve method steps during bulk import', {
						solveId: input.id,
						error: e,
					});
				}
			}
		}

		// Update user's last solve timestamp
		await updateUserAccountWithParams(user.id, {
			last_solve_at: new Date(),
		});
	}
}

/**
 * Solve.step_summary: the step breakdown as one short string (shared/util/solve/step_summary.ts),
 * which is what the sync fragment carries to a device instead of the step rows: about 190
 * bytes against ~2 KB a smart solve. Worked out from the rows the query already loaded, so
 * there is no column to fill and no old solve to backfill; a query that did not load the rows
 * (Basic restore, any non-sync read) answers null. The full rows stay on solve_method_steps
 * for the solve card and older app versions.
 */
@Resolver(() => Solve)
export class SolveStepSummaryResolver {
	@FieldResolver(() => String, { nullable: true })
	step_summary(@Root() solve: Solve): string | null {
		return encodeStepSummary(solve?.solve_method_steps);
	}
}
