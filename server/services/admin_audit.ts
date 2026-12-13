import {getPrisma} from '../database';
import {logger} from './logger';
import type {AdminAuditAction} from '../../shared/admin_audit';

export interface AdminActionInput {
	/** The admin who acted; null only for a system caller. */
	actorId: string | null | undefined;
	action: AdminAuditAction;
	/** The member the action was about, when there is one. */
	targetUserId?: string | null;
	/**
	 * What the row names as the target. Defaults to the member's username (or email),
	 * read now: for a deletion, pass it in, because the account is gone afterwards.
	 * Actions without a member name their object here (promo code, set, announcement).
	 */
	targetLabel?: string | null;
	/** Duration, reason, old and new values: stored as JSON. */
	details?: Record<string, unknown> | null;
}

/** The name a row keeps for a member, readable after the account is deleted. */
export function auditLabelFor(user: {username?: string | null; email?: string | null; id?: string} | null | undefined): string {
	return user?.username || user?.email || user?.id || '';
}

/**
 * Which fields an admin change actually moved: {key: {from, to}}, skipping keys whose
 * value stayed the same. Dates and objects compare by their JSON form.
 */
export function changedFields(before: Record<string, any>, updates: Record<string, any>): Record<string, {from: unknown; to: unknown}> {
	const out: Record<string, {from: unknown; to: unknown}> = {};
	for (const [key, to] of Object.entries(updates)) {
		if (to === undefined) continue;
		const from = before?.[key] ?? null;
		if (JSON.stringify(from) === JSON.stringify(to)) continue;
		out[key] = {from, to};
	}
	return out;
}

/**
 * Writes one audit row. Never throws: a failed log line must not undo or fail the
 * admin's action, so errors are logged and swallowed.
 */
export async function recordAdminAction(input: AdminActionInput): Promise<void> {
	try {
		const prisma = getPrisma();
		let label = input.targetLabel ?? null;
		if (label === null && input.targetUserId) {
			const user = await prisma.userAccount.findUnique({
				where: {id: input.targetUserId},
				select: {id: true, username: true, email: true},
			});
			label = auditLabelFor(user) || input.targetUserId;
		}
		await prisma.adminAuditLog.create({
			data: {
				actor_id: input.actorId ?? null,
				target_user_id: input.targetUserId ?? null,
				target_label: (label ?? '').slice(0, 300),
				action: input.action,
				details: input.details ? JSON.stringify(input.details) : null,
			},
		});
	} catch (e) {
		logger.error('[AdminAudit] record failed', {action: input.action, error: (e as any)?.message});
	}
}
