import {createCompetitionDb} from '../../__test__/fake_db';
import {getPrisma} from '../../database';
import {sendPushToUser} from '../push';
import {WcaApiService} from '../WcaApiService';
import {GROUPS_QUIET_MS, groupsHash} from '../CompetitionLifecycle';
import {syncStatesFromWcif} from '../CompetitionLifecycleDiscovery';
import {runCompetitionLifecycleTick} from '../cron_competition_lifecycle';
import {readPageWcif} from '../wca_page_cache';

// A "groups are out" push is opened within seconds, so the page must already
// hold the WCIF the push was decided on.

jest.mock('../../database');
jest.mock('../logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
const mockStore = new Map<string, string>();
jest.mock('../redis', () => ({
	...jest.requireActual('../redis'),
	acquireRedisLock: async () => ({release: async () => {}}),
	getValueFromRedis: async ({key}: any) => (key.includes('gate:') ? '1' : mockStore.get(key) ?? null),
	setKeyInRedis: async ({key}: any, v: string) => void mockStore.set(key, v),
}));
jest.mock('../push', () => ({sendPushToUser: jest.fn()}));
jest.mock('../../models/notification_preference', () => ({getUserIdsWithPrefDisabled: async () => new Set()}));
jest.mock('../CompetitionLifecycleDiscovery', () => ({
	upsertWatchFromWcif: async () => null,
	syncStatesFromWcif: jest.fn(),
}));

const DAY = 24 * 60 * 60 * 1000;
const timeline: any = {
	kind: 'assigned',
	entries: [{key: '333-r1-g1:competitor', code: 'competitor', activityCode: '333-r1-g1', start: '2099-01-01T09:00:00Z', end: '2099-01-01T09:30:00Z'}],
};

it('at the moment of the push the page already reads the new groups', async () => {
	const db = createCompetitionDb();
	(getPrisma as jest.Mock).mockReturnValue(db.prisma);
	const user = db.seed('userAccount', {id: 'u1', settings: {locale: 'tr'}});
	db.seed('competitionLifecycleWatch', {
		competition_id: 'Comp2026', source: 'wca', name: 'Comp', timezone: 'UTC', next_check_at: new Date(0),
		start_date: new Date(Date.now() + 2 * DAY), end_date: new Date(Date.now() + 3 * DAY),
	});
	const state = db.seed('competitionLifecycleState', {
		user_id: 'u1', competition_id: 'Comp2026', registrant_id: 7, groups_notified_at: null,
		groups_pending_hash: groupsHash(timeline), groups_pending_since: new Date(Date.now() - GROUPS_QUIET_MS - 1000),
	});
	(syncStatesFromWcif as jest.Mock).mockResolvedValue([{state: {...state, user}, timeline}]);

	// WCA answers the page slowly from here on; only what is stored can be shown.
	const page = jest.spyOn(WcaApiService, 'readCompetitionWcif').mockResolvedValueOnce({groups: 'none'});
	await readPageWcif('Comp2026');
	page.mockResolvedValueOnce({groups: 'published'}).mockReturnValue(new Promise(() => {}));

	let opened: any;
	(sendPushToUser as jest.Mock).mockImplementation(async () => {
		opened = await readPageWcif('Comp2026');
	});
	await runCompetitionLifecycleTick();
	expect(sendPushToUser).toHaveBeenCalledTimes(1);
	expect(opened).toEqual({groups: 'published'});
});
