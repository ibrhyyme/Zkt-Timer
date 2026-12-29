import type { PrismaClient } from '@prisma/client';
import { MAX_PROFILE_SOLVES } from '../../shared/saved_solves';
import { findTombstoned } from './deleted_record';

/**
 * Prisma access for saved solves (SavedSolve.resolver.ts): the solves a member keeps, and the few
 * of them shown on the profile. Deleting a solve removes its row through the foreign key, so no
 * delete path has to know about this table.
 */

export const SAVED_SOLVE_SELECT = { solve_id: true, saved: true, set_at: true, profile_place: true } as const;

/**
 * What a visitor gets of a solve shown on a profile, enough to draw its card. No notes, session,
 * moves or device: opening the card asks solve(id), which has its own rules.
 */
export const FAVORITE_SOLVE_SELECT = {
	id: true,
	user_id: true,
	time: true,
	raw_time: true,
	cube_type: true,
	scramble_subset: true,
	scramble: true,
	dnf: true,
	plus_two: true,
	started_at: true,
	is_smart_cube: true,
	is_virtual_cube: true,
} as const;

export interface SaveChange {
	solve_id: string;
	saved: boolean;
	set_at: Date;
}

/**
 * The caller's rows, newest first, removed ones too (saved: false): a device whose clock runs behind
 * needs the time of the removal, or saving the solve again would count as the older press.
 */
export async function listSavedSolves(prisma: PrismaClient, userId: string) {
	return prisma.savedSolve.findMany({
		where: { user_id: userId },
		orderBy: { set_at: 'desc' },
		select: SAVED_SOLVE_SELECT,
	});
}

/**
 * Applies save / unsave presses. The newer press wins per solve, whichever device it came from and
 * in whatever order they arrive.
 */
export async function applySaveChanges(prisma: PrismaClient, userId: string, changes: SaveChange[]) {
	const newest = new Map<string, SaveChange>();
	for (const change of changes) {
		const held = newest.get(change.solve_id);
		if (!held || held.set_at < change.set_at) newest.set(change.solve_id, change);
	}
	const ids = [...newest.keys()];

	const solves = await prisma.solve.findMany({ where: { id: { in: ids } }, select: { id: true, user_id: true } });
	const ownerOf = new Map(solves.map((s) => [s.id, s.user_id]));
	const own = ids.filter((id) => ownerOf.get(id) === userId);
	const missing = ids.filter((id) => !ownerOf.has(id));
	const deleted = await findTombstoned(prisma, userId, 'solve', missing);

	if (own.length) {
		// Insert first, then update only what is older: whichever of two devices writes last, the
		// newer press stays.
		await prisma.savedSolve.createMany({
			data: own.map((id) => ({ ...newest.get(id), user_id: userId })),
			skipDuplicates: true,
		});
		const stored = await prisma.savedSolve.findMany({ where: { solve_id: { in: own } }, select: SAVED_SOLVE_SELECT });
		for (const row of stored) {
			const { saved, set_at } = newest.get(row.solve_id);
			if (row.set_at >= set_at) continue;
			await prisma.savedSolve.updateMany({
				where: { solve_id: row.solve_id, set_at: { lt: set_at } },
				// A solve no longer saved leaves the profile too.
				data: { saved, set_at, ...(saved ? {} : { profile_place: null }) },
			});
		}
	}

	return {
		saved_solves: own.length
			? await prisma.savedSolve.findMany({ where: { solve_id: { in: own } }, select: SAVED_SOLVE_SELECT })
			: [],
		waiting: missing.filter((id) => !deleted.has(id)),
		gone: ids.filter((id) => deleted.has(id) || (ownerOf.has(id) && ownerOf.get(id) !== userId)),
	};
}

/**
 * Shows exactly these solves on the profile, in this order. Returns false when one of them is not
 * among the member's saved solves; nothing changes then.
 */
export async function setProfileSolves(prisma: PrismaClient, userId: string, ids: string[]): Promise<boolean> {
	const known = await prisma.savedSolve.count({ where: { user_id: userId, saved: true, solve_id: { in: ids } } });
	if (known !== ids.length) return false;

	const write = () =>
		prisma.$transaction([
			// The old places are emptied first: (user_id, profile_place) is unique, so a solve could
			// not take a place another one still holds.
			prisma.savedSolve.updateMany({
				where: { user_id: userId, profile_place: { not: null } },
				data: { profile_place: null },
			}),
			...ids.map((id, i) =>
				prisma.savedSolve.updateMany({
					where: { user_id: userId, solve_id: id, saved: true },
					data: { profile_place: i + 1 },
				})
			),
		]);
	try {
		await write();
	} catch (error: any) {
		// Two devices choosing at once: the other choice is in now, this one replaces it.
		if (error?.code !== 'P2002') throw error;
		await write();
	}
	return true;
}

/** The solves a member chose to show, in their order. Open to every visitor of the profile. */
export async function getFavoriteSolves(prisma: PrismaClient, userId: string) {
	const rows = await prisma.savedSolve.findMany({
		where: { user_id: userId, saved: true, profile_place: { not: null } },
		orderBy: { profile_place: 'asc' },
		take: MAX_PROFILE_SOLVES,
		select: { solve: { select: FAVORITE_SOLVE_SELECT } },
	});
	return rows.map((row) => row.solve);
}
