import {Arg, Authorized, Int, Query, Resolver} from 'type-graphql';
import {Role} from '../middlewares/auth';
import {getPrisma} from '../database';
import {publicUserInclude} from '../models/user_account';
import {PaginatedAdminAuditEntries} from '../schemas/AdminAudit.schema';
import {isAdminAuditAction} from '../../shared/admin_audit';

export const ADMIN_AUDIT_PAGE_SIZE = 50;

@Resolver()
export class AdminAuditResolver {
	/** Admin actions, newest first; any filter left out matches everything. */
	@Authorized([Role.ADMIN])
	@Query(() => PaginatedAdminAuditEntries)
	async adminAuditLog(
		@Arg('targetUserId', () => String, {nullable: true}) targetUserId?: string,
		@Arg('actorId', () => String, {nullable: true}) actorId?: string,
		@Arg('action', () => String, {nullable: true}) action?: string,
		// No `= 0` default here: babel's legacy decorators leave a decorated
		// parameter with a default untransformed and the compiled server fails to parse.
		@Arg('page', () => Int, {nullable: true, defaultValue: 0}) page?: number
	): Promise<PaginatedAdminAuditEntries> {
		const where: Record<string, unknown> = {};
		if (targetUserId) where.target_user_id = targetUserId;
		if (actorId) where.actor_id = actorId;
		if (action) where.action = isAdminAuditAction(action) ? action : '__none__';

		const skip = Math.max(0, Math.floor(page ?? 0)) * ADMIN_AUDIT_PAGE_SIZE;
		const prisma = getPrisma();
		const [rows, total] = await Promise.all([
			prisma.adminAuditLog.findMany({
				where,
				orderBy: [{created_at: 'desc'}, {id: 'desc'}],
				skip,
				take: ADMIN_AUDIT_PAGE_SIZE,
				include: {
					actor: publicUserInclude,
					target: publicUserInclude,
				},
			}),
			prisma.adminAuditLog.count({where}),
		]);

		return {items: rows as any, total, hasMore: skip + rows.length < total};
	}
}
