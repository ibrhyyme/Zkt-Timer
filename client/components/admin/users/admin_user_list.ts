// Pure pieces of the admin user list: which filter options exist, how a selection becomes
// the server's AdminUserFiltersInput, and which tags a row shows.

export type FilterGroup = 'platforms' | 'logins' | 'tiers' | 'statuses' | 'roles';

/** Every group and its options, in display order. Values are what the server expects. */
export const FILTER_GROUPS: Array<{group: FilterGroup; options: string[]}> = [
	{group: 'platforms', options: ['WEB', 'ANDROID', 'IOS']},
	{group: 'logins', options: ['google', 'apple', 'wca', 'zkt']},
	{group: 'tiers', options: ['basic', 'pro', 'premium']},
	{group: 'statuses', options: ['email_verified', 'verified', 'banned']},
	{group: 'roles', options: ['admin', 'mod']},
];

export type FilterSelection = Record<FilterGroup, string[]>;

export const EMPTY_SELECTION: FilterSelection = {platforms: [], logins: [], tiers: [], statuses: [], roles: []};

export function toggleOption(selection: FilterSelection, group: FilterGroup, option: string): FilterSelection {
	const current = selection[group];
	const next = current.includes(option) ? current.filter((o) => o !== option) : [...current, option];
	return {...selection, [group]: next};
}

export function selectionCount(selection: FilterSelection): number {
	return Object.values(selection).reduce((sum, list) => sum + list.length, 0);
}

/** Only the groups with a choice; undefined when nothing is picked. */
export function toServerFilters(selection: FilterSelection): Partial<FilterSelection> | undefined {
	const out: Partial<FilterSelection> = {};
	for (const {group} of FILTER_GROUPS) {
		if (selection[group].length) out[group] = selection[group];
	}
	return Object.keys(out).length ? out : undefined;
}

export interface ListUser {
	is_pro?: boolean | null;
	is_premium?: boolean | null;
	banned_forever?: boolean | null;
	banned_until?: string | null;
	last_platform?: string | null;
	platforms_seen?: string[] | null;
	pushTokens?: Array<{platform?: string | null} | null> | null;
	social_identities?: Array<{provider?: string | null} | null> | null;
	integrations?: Array<{service_name?: string | null} | null> | null;
}

export type Tier = 'basic' | 'pro' | 'premium';

/** Premium first: granting it clears is_pro, but a stale row may still carry both. */
export function tierOf(user: ListUser): Tier {
	if (user.is_premium) return 'premium';
	if (user.is_pro) return 'pro';
	return 'basic';
}

export function isBanned(user: ListUser, now: Date): boolean {
	return Boolean(user.banned_forever || (user.banned_until && new Date(user.banned_until) > now));
}

/** Sign-in ways in a fixed order: Google, Apple, WCA, ZKT. */
export function loginsOf(user: ListUser): string[] {
	const have = new Set<string>();
	for (const s of user.social_identities ?? []) if (s?.provider) have.add(s.provider);
	for (const i of user.integrations ?? []) if (i?.service_name) have.add(i.service_name);
	return ['google', 'apple', 'wca', 'zkt'].filter((l) => have.has(l));
}

export interface DeviceTags {
	/** 'web' | 'android' | 'ios', in a fixed order. */
	devices: string[];
	/** The latest one, highlighted; null when unknown. */
	last: string | null;
	/** True when the list came from push tokens because no heartbeat recorded a device yet. */
	fromPushTokens: boolean;
}

export function devicesOf(user: ListUser): DeviceTags {
	const order = ['web', 'android', 'ios'];
	const seen = (user.platforms_seen ?? []).map((p) => p.toLowerCase());
	if (seen.length) {
		return {
			devices: order.filter((d) => seen.includes(d)),
			last: user.last_platform && order.includes(user.last_platform) ? user.last_platform : null,
			fromPushTokens: false,
		};
	}
	const tokens = (user.pushTokens ?? []).map((t) => (t?.platform ?? '').toLowerCase());
	return {devices: order.filter((d) => tokens.includes(d)), last: null, fromPushTokens: true};
}
