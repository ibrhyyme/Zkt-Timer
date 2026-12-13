import {
	devicesOf,
	EMPTY_SELECTION,
	isBanned,
	loginsOf,
	selectionCount,
	tierOf,
	toggleOption,
	toServerFilters,
} from '../admin_user_list';

describe('filter selection', () => {
	it('toggles an option on and off inside its group', () => {
		const on = toggleOption(EMPTY_SELECTION, 'tiers', 'premium');
		expect(on.tiers).toEqual(['premium']);
		expect(toggleOption(on, 'tiers', 'premium').tiers).toEqual([]);
		expect(EMPTY_SELECTION.tiers).toEqual([]);
	});

	it('sends only the groups with a choice, nothing when empty', () => {
		expect(toServerFilters(EMPTY_SELECTION)).toBeUndefined();
		const s = toggleOption(toggleOption(EMPTY_SELECTION, 'platforms', 'IOS'), 'logins', 'apple');
		expect(toServerFilters(s)).toEqual({platforms: ['IOS'], logins: ['apple']});
		expect(selectionCount(s)).toBe(2);
	});
});

describe('row tags', () => {
	it('reads Premium even when is_pro was left on', () => {
		expect(tierOf({is_pro: true, is_premium: true})).toBe('premium');
		expect(tierOf({is_pro: true})).toBe('pro');
		expect(tierOf({})).toBe('basic');
	});

	it('orders sign-in ways Google, Apple, WCA, ZKT', () => {
		const user = {
			integrations: [{service_name: 'zkt'}, {service_name: 'wca'}],
			social_identities: [{provider: 'apple'}, {provider: 'google'}],
		};
		expect(loginsOf(user)).toEqual(['google', 'apple', 'wca', 'zkt']);
		expect(loginsOf({})).toEqual([]);
	});

	it('uses heartbeat devices and marks the latest', () => {
		const tags = devicesOf({platforms_seen: ['ios', 'web'], last_platform: 'ios', pushTokens: [{platform: 'ANDROID'}]});
		expect(tags).toEqual({devices: ['web', 'ios'], last: 'ios', fromPushTokens: false});
	});

	it('falls back to push token platforms before device tracking', () => {
		const tags = devicesOf({platforms_seen: [], pushTokens: [{platform: 'ANDROID'}, {platform: 'WEB'}]});
		expect(tags).toEqual({devices: ['web', 'android'], last: null, fromPushTokens: true});
	});

	it('treats an expired temporary ban as lifted', () => {
		const now = new Date('2026-12-12T12:00:00Z');
		expect(isBanned({banned_until: '2026-12-13T00:00:00Z'}, now)).toBe(true);
		expect(isBanned({banned_until: '2026-12-01T00:00:00Z'}, now)).toBe(false);
		expect(isBanned({banned_forever: true}, now)).toBe(true);
	});
});
