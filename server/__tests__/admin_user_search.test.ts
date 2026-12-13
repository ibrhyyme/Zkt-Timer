import {adminUserFilterConditions, adminUserSearchCondition} from '../util/admin_user_search';

const NOW = new Date('2026-12-12T12:00:00Z');

describe('adminUserSearchCondition', () => {
	it('is null for an empty query', () => {
		expect(adminUserSearchCondition('  ')).toBeNull();
	});

	it('covers username, email, names, WCA and ZKT identities', () => {
		const or = adminUserSearchCondition('ali').OR;
		const keys = or.map((c: any) => Object.keys(c).join('+'));
		expect(keys).toEqual(['username', 'email', 'first_name', 'last_name', 'integrations', 'integrations']);
		expect(or[5].integrations.some.service_name).toBe('zkt');
		expect(or[5].integrations.some.OR).toHaveLength(2);
	});

	it('matches a ZKT member number only for digits', () => {
		const zkt = adminUserSearchCondition('1234').OR[5].integrations.some.OR;
		expect(zkt).toContainEqual({zkt_member_no: 1234});
		const huge = adminUserSearchCondition('99999999999').OR[5].integrations.some.OR;
		expect(huge.some((c: any) => 'zkt_member_no' in c)).toBe(false);
	});

	it('splits a full name over first and last name', () => {
		const or = adminUserSearchCondition('Ali Can Yılmaz').OR;
		const splits = or.filter((c: any) => c.first_name && c.last_name);
		expect(splits.map((c: any) => [c.first_name.contains, c.last_name.contains])).toEqual([
			['Ali', 'Can Yılmaz'],
			['Ali Can', 'Yılmaz'],
		]);
	});
});

describe('adminUserFilterConditions', () => {
	it('returns nothing without filters', () => {
		expect(adminUserFilterConditions(undefined, NOW)).toEqual([]);
		expect(adminUserFilterConditions({}, NOW)).toEqual([]);
	});

	it('ORs inside a group and ANDs groups together', () => {
		const conds = adminUserFilterConditions({tiers: ['pro', 'premium'], roles: ['admin']}, NOW);
		expect(conds).toEqual([
			{OR: [{is_pro: true, is_premium: false}, {is_premium: true}]},
			{admin: true},
		]);
	});

	it('keeps Pro and Premium apart (granting Premium clears is_pro)', () => {
		expect(adminUserFilterConditions({tiers: ['premium']}, NOW)).toEqual([{is_premium: true}]);
		expect(adminUserFilterConditions({tiers: ['basic']}, NOW)).toEqual([{is_pro: false, is_premium: false}]);
	});

	it('matches devices from heartbeats, push tokens only when none were recorded', () => {
		expect(adminUserFilterConditions({platforms: ['WEB', 'IOS', 'BOGUS']}, NOW)).toEqual([
			{
				OR: [
					{platforms_seen: {hasSome: ['web', 'ios']}},
					{platforms_seen: {isEmpty: true}, pushTokens: {some: {platform: {in: ['WEB', 'IOS']}}}},
				],
			},
		]);
	});

	it('splits sign-in ways between social identities and integrations', () => {
		expect(adminUserFilterConditions({logins: ['apple', 'wca']}, NOW)).toEqual([
			{
				OR: [
					{social_identities: {some: {provider: {in: ['apple']}}}},
					{integrations: {some: {service_name: {in: ['wca']}}}},
				],
			},
		]);
	});

	it('ignores a group made only of unknown values', () => {
		expect(adminUserFilterConditions({statuses: ['nope'], roles: ['root']}, NOW)).toEqual([]);
	});

	it('still honours the older single switches', () => {
		expect(adminUserFilterConditions({is_pro: true, banned: true}, NOW)).toEqual([
			{is_pro: true},
			{OR: [{banned_forever: true}, {banned_until: {gt: NOW}}]},
		]);
	});
});
