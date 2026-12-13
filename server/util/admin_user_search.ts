import type {AdminUserFiltersInput} from '../schemas/Pagination.schema';

const PLATFORMS = ['WEB', 'ANDROID', 'IOS'];
const SOCIAL_LOGINS = ['google', 'apple'];
const INTEGRATION_LOGINS = ['wca', 'zkt'];
const INT32_MAX = 2147483647;

function known(values: string[] | undefined, allowed: string[]): string[] {
	return (values ?? []).filter((v) => allowed.includes(v));
}

function anyOf(parts: any[]): any | null {
	if (parts.length === 0) return null;
	return parts.length === 1 ? parts[0] : {OR: parts};
}

/** Username, email, name, WCA identity and ZKT identity (ID, name, member number). */
export function adminUserSearchCondition(rawQuery: string): any | null {
	const q = rawQuery.trim();
	if (!q) return null;

	const contains = {contains: q, mode: 'insensitive'};
	const or: any[] = [
		{username: contains},
		{email: contains},
		{first_name: contains},
		{last_name: contains},
		{
			integrations: {
				some: {
					service_name: 'wca',
					OR: [{wca_name: contains}, {wca_id: contains}, {wca_user_id: contains}],
				},
			},
		},
	];

	const zkt: any[] = [{zkt_id: contains}, {zkt_name: contains}];
	if (/^\d+$/.test(q) && Number(q) <= INT32_MAX) zkt.push({zkt_member_no: Number(q)});
	or.push({integrations: {some: {service_name: 'zkt', OR: zkt}}});

	// "Ali Can Yılmaz": first and last name live in two columns, so try each split point.
	const words = q.split(/\s+/);
	for (let i = 1; i < words.length && i <= 3; i++) {
		or.push({
			first_name: {contains: words.slice(0, i).join(' '), mode: 'insensitive'},
			last_name: {contains: words.slice(i).join(' '), mode: 'insensitive'},
		});
	}

	return {OR: or};
}

/**
 * One condition per filter group: options inside a group are OR, groups are AND.
 * Unknown option values are dropped, so a group of only unknowns filters nothing.
 */
export function adminUserFilterConditions(filters: AdminUserFiltersInput | undefined, now: Date): any[] {
	if (!filters) return [];
	const conditions: any[] = [];

	// Older single switches (AdminProUsers.graphql still sends is_pro), each an AND.
	if (filters.admin) conditions.push({admin: true});
	if (filters.mod) conditions.push({mod: true});
	if (filters.is_pro) conditions.push({is_pro: true});
	if (filters.email_verified) conditions.push({email_verified: true});
	if (filters.verified) conditions.push({verified: true});
	if (filters.banned) conditions.push({OR: [{banned_forever: true}, {banned_until: {gt: now}}]});
	if (filters.has_wca) conditions.push({integrations: {some: {service_name: 'wca'}}});
	if (filters.has_zkt) conditions.push({integrations: {some: {service_name: 'zkt'}}});

	// Devices come from the heartbeat (platforms_seen). An account not active since that
	// began has an empty list, and then its push token platforms stand in.
	const platforms = known(filters.platforms, PLATFORMS);
	if (platforms.length) {
		conditions.push({
			OR: [
				{platforms_seen: {hasSome: platforms.map((p) => p.toLowerCase())}},
				{platforms_seen: {isEmpty: true}, pushTokens: {some: {platform: {in: platforms}}}},
			],
		});
	}

	const social = known(filters.logins, SOCIAL_LOGINS);
	const integrations = known(filters.logins, INTEGRATION_LOGINS);
	const logins = anyOf([
		...(social.length ? [{social_identities: {some: {provider: {in: social}}}}] : []),
		...(integrations.length ? [{integrations: {some: {service_name: {in: integrations}}}}] : []),
	]);
	if (logins) conditions.push(logins);

	// Granting Premium clears is_pro, so each tier is told apart by both flags.
	const tierMap: Record<string, any> = {
		basic: {is_pro: false, is_premium: false},
		pro: {is_pro: true, is_premium: false},
		premium: {is_premium: true},
	};
	const tiers = anyOf(known(filters.tiers, Object.keys(tierMap)).map((t) => tierMap[t]));
	if (tiers) conditions.push(tiers);

	const statusMap: Record<string, any> = {
		email_verified: {email_verified: true},
		verified: {verified: true},
		banned: {OR: [{banned_forever: true}, {banned_until: {gt: now}}]},
	};
	const statuses = anyOf(known(filters.statuses, Object.keys(statusMap)).map((s) => statusMap[s]));
	if (statuses) conditions.push(statuses);

	const roles = anyOf(known(filters.roles, ['admin', 'mod']).map((r) => ({[r]: true})));
	if (roles) conditions.push(roles);

	return conditions;
}
