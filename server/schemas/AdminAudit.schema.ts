import {Field, ObjectType} from 'type-graphql';
import {PublicUserAccount} from './UserAccount.schema';
import PaginatedResponse from './Pagination.schema';

/** One admin action. Both sides carry only public user fields. */
@ObjectType()
export class AdminAuditEntry {
	@Field()
	id: string;

	/** One of ADMIN_AUDIT_ACTIONS (shared/admin_audit.ts). */
	@Field()
	action: string;

	/** Null once the admin's account is deleted. */
	@Field(() => PublicUserAccount, {nullable: true})
	actor?: PublicUserAccount | null;

	/** Null when the action had no member target or the member was deleted. */
	@Field(() => String, {nullable: true})
	target_user_id?: string | null;

	@Field(() => PublicUserAccount, {nullable: true})
	target?: PublicUserAccount | null;

	/** The target's name at the time; still readable after a deletion. */
	@Field()
	target_label: string;

	/** JSON: duration, reason, old and new values. */
	@Field(() => String, {nullable: true})
	details?: string | null;

	@Field()
	created_at: Date;
}

@ObjectType()
export class PaginatedAdminAuditEntries extends PaginatedResponse(AdminAuditEntry) {}
