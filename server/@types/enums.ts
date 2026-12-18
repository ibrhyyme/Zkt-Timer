export enum NotificationType {
	// Signup totals, three times a day (admins only).
	ADMIN_SIGNUP_DIGEST = 'admin_signup_digest',
	MEMBERSHIP_GRANTED = 'membership_granted',
	ADMIN_PRO_PURCHASE = 'admin_pro_purchase',
	ADMIN_PRO_CANCELLATION = 'admin_pro_cancellation',
	ADMIN_SUPPORT_TICKET = 'admin_support_ticket',
	SUPPORT_TICKET_REPLY = 'support_ticket_reply',
	ADMIN_SUPPORT_TICKET_REPLY = 'admin_support_ticket_reply',
	// A member entered or withdrew from a ZKT competition (federation admins only).
	ZKT_ADMIN_REGISTRATION = 'zkt_admin_registration',
	WCA_RESULT_ENTERED = 'wca_result_entered',
	WCA_ROUND_FINISHED = 'wca_round_finished',
	WCA_COMPETITION_COUNTDOWN = 'wca_competition_countdown',
	WCA_RECORD_BROKEN = 'wca_record_broken',
	ZKT_RECORD_BROKEN = 'zkt_record_broken',
	WCA_FOLLOW_RESULT_ENTERED = 'wca_follow_result_entered',
	WCA_FOLLOW_ROUND_FINISHED = 'wca_follow_round_finished',
	WCA_FOLLOW_COUNTDOWN = 'wca_follow_countdown',
	// Competition lifecycle. Each value is also a NotificationPreference column,
	// so a user can switch the push off per type.
	ZKT_COMPETITION_ANNOUNCED = 'zkt_competition_announced',
	COMPETITION_GROUPS_PUBLISHED = 'competition_groups_published',
	COMPETITION_SCHEDULE_CHANGED = 'competition_schedule_changed',
	COMPETITION_RESULTS_OFFICIAL = 'competition_results_official',
	// Online Battle duel challenge from a profile. Also a NotificationPreference column.
	BATTLE_CHALLENGE = 'battle_challenge',
	// Online score entry: a group's 3rd and 4th attempts are in (ZKT delegates and
	// organisers). Also a NotificationPreference column.
	ZKT_JUDGE_GROUP_PROGRESS = 'zkt_judge_group_progress',
	// Online score entry: a judge asks for a correction or an extra (the staff who
	// can approve it). Also a NotificationPreference column.
	ZKT_JUDGE_REQUEST = 'zkt_judge_request',
	// Online score entry: the judge ended a finished card, the competitor gets the
	// unofficial result. No preference column (like the per-round result notices).
	ZKT_UNOFFICIAL_RESULT = 'zkt_unofficial_result',
}

export enum MetricLogType {
	DELETE_USER_ACCOUNT = 'DELETE_USER_ACCOUNT'
}
