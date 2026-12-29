// Admin panel actions the audit log records (server/services/admin_audit.ts). The client
// lists them in the action filter and names each one through admin_audit.action_<key>.

export const ADMIN_AUDIT_ACTIONS = [
	'ban',
	'unban',
	'verify',
	'unverify',
	'mod_grant',
	'mod_revoke',
	'pro_grant',
	'pro_revoke',
	'premium_grant',
	'premium_revoke',
	'account_delete',
	'user_data_export',
	'push_send',
	'pro_gift_offer',
	'regular_solver_hide',
	'regular_solver_show',
	'reports_resolve',
	'support_ticket_resolve',
	'site_config_update',
	'feature_access_update',
	'alg_set_hide',
	'alg_set_show',
	'battle_void',
	'announcement_create',
	'announcement_update',
	'announcement_delete',
	'promo_create',
	'promo_activate',
	'promo_deactivate',
	'promo_delete',
	'bulk_email',
] as const;

export type AdminAuditAction = (typeof ADMIN_AUDIT_ACTIONS)[number];

export function isAdminAuditAction(value: unknown): value is AdminAuditAction {
	return typeof value === 'string' && (ADMIN_AUDIT_ACTIONS as readonly string[]).includes(value);
}
