import {createCompetitionDb} from '../../__test__/fake_db';
import {getPrisma} from '../../database';
import {sendPushToUser} from '../push';
import {acquireRedisLock, fetchDataFromCache} from '../redis';
import {WcaApiService} from '../WcaApiService';
import {ZktFederationService} from '../ZktFederationService';
import {initWcaCompetitionCountdownCronJob} from '../cron_wca_countdown';

let mockTick: () => Promise<void>;
jest.mock('cron', () => ({
	CronJob: jest.fn().mockImplementation((_time: string, fn: () => Promise<void>) => {
		mockTick = fn;
		return {running: true};
	}),
}));
jest.mock('../../database');
jest.mock('../logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
jest.mock('../redis', () => ({
	...jest.requireActual('../redis'),
	acquireRedisLock: jest.fn(),
	fetchDataFromCache: jest.fn(),
}));
jest.mock('../push', () => ({sendPushToUser: jest.fn()}));
jest.mock('../ZktFederationService', () => ({ZktFederationService: {fetchWcif: jest.fn()}}));

const push = sendPushToUser as jest.Mock;
const wcaWcif = jest.spyOn(WcaApiService, 'fetchCompetitionWcif');
const wcaInfo = jest.spyOn(WcaApiService, 'fetchCompetitionInfo');
const zktWcif = ZktFederationService.fetchWcif as jest.Mock;

const DAY = 24 * 60 * 60 * 1000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
const utcDay = (offset: number) => new Date(`${day(offset)}T00:00:00.000Z`);

const person = (over: any) => ({registrantId: 7, name: 'Ali Yılmaz', wcaId: null, registration: {status: 'accepted'}, ...over});
const wcif = (offset: number, over: any = {}) => ({
	name: 'Bursa Open 2026',
	schedule: {
		startDate: day(offset),
		numberOfDays: 1,
		venues: [{timezone: 'Europe/Istanbul', rooms: [{activities: [{startTime: `${day(offset)}T06:00:00Z`}]}]}],
	},
	persons: [person({wcaId: '2020YILM01'})],
	extensions: [],
	...over,
});

let db: ReturnType<typeof createCompetitionDb>;
beforeEach(() => {
	jest.clearAllMocks();
	db = createCompetitionDb();
	(getPrisma as jest.Mock).mockReturnValue(db.prisma);
	(acquireRedisLock as jest.Mock).mockResolvedValue({release: jest.fn()});
	(fetchDataFromCache as jest.Mock).mockImplementation((_k: any, fn: any) => fn());
	wcaWcif.mockResolvedValue(wcif(3));
	wcaInfo.mockResolvedValue({id: 'Comp2026', cancelled_at: null});
	zktWcif.mockResolvedValue(wcif(3, {persons: [person({})]}));
	process.env.PRO_ENABLED = 'true';
	db.seed('userAccount', {id: 'u1', settings: {locale: 'tr'}, is_pro: true});
	initWcaCompetitionCountdownCronJob();
});
const addState = (over: any = {}) =>
	db.seed('wcaCompetitionNotificationState', {
		user_id: 'u1',
		competition_id: 'Comp2026',
		wca_id: '2020YILM01',
		person_name: 'Ali Yılmaz',
		start_date: utcDay(3),
		end_date: utcDay(3),
		...over,
	});

it('names a WCA competition and its start in the venue clock, once', async () => {
	addState();
	await mockTick();
	await mockTick();
	expect(push).toHaveBeenCalledTimes(1);
	expect(push.mock.calls[0][1]).toBe('3 gün sonra: Bursa Open 2026');
	expect(push.mock.calls[0][2]).toContain('09:00');
	expect(push.mock.calls[0][3].link).toBe('/competitions/Comp2026');
});

it('names a ZKT competition, never its address', async () => {
	addState({competition_id: 'zkt-bursa-open', wca_id: '', registrant_id: 7});
	wcaWcif.mockResolvedValue(null);
	await mockTick();
	expect(push.mock.calls[0][1]).toBe('3 gün sonra: Bursa Open 2026');
	expect(push.mock.calls[0][2]).toContain('09:00');
});

it('followers of a ZKT competition get their reminder too', async () => {
	db.seed('competitionFollow', {user_id: 'u1', competition_id: 'zkt-bursa-open', followed_registrant_id: 7, followed_name: 'Ali Yılmaz'});
	wcaWcif.mockResolvedValue(null);
	await mockTick();
	expect(push).toHaveBeenCalledTimes(1);
});

it('says nothing to someone who withdrew after opening the page', async () => {
	addState();
	wcaWcif.mockResolvedValue(wcif(3, {persons: [person({wcaId: '2019OTHE01'})]}));
	await mockTick();
	expect(push).not.toHaveBeenCalled();
});

it('says nothing about a cancelled ZKT competition', async () => {
	addState({competition_id: 'zkt-bursa-open', wca_id: '', registrant_id: 7});
	zktWcif.mockResolvedValue(
		wcif(3, {persons: [person({})], extensions: [{id: 'org.zktimer.zktCompetition.v1', data: {status: 'CANCELLED'}}]})
	);
	await mockTick();
	expect(push).not.toHaveBeenCalled();
});

it('says nothing about a cancelled WCA competition', async () => {
	addState();
	wcaInfo.mockResolvedValue({id: 'Comp2026', cancelled_at: '2026-12-01T00:00:00Z'});
	await mockTick();
	expect(push).not.toHaveBeenCalled();
});

it('a postponed competition is counted from its new date', async () => {
	addState();
	wcaWcif.mockResolvedValue(wcif(31));
	await mockTick();
	expect(push).not.toHaveBeenCalled();
	expect(db.rows('wcaCompetitionNotificationState')[0].start_date).toEqual(utcDay(31));
});

it('the first morning in Australia is the day before in UTC, and still the first start', async () => {
	addState();
	wcaWcif.mockResolvedValue(
		wcif(3, {
			schedule: {
				startDate: day(3),
				numberOfDays: 1,
				venues: [
					{
						timezone: 'Australia/Brisbane',
						rooms: [{activities: [{startTime: `${day(2)}T23:00:00Z`}, {startTime: `${day(3)}T01:30:00Z`}]}],
					},
				],
			},
		})
	);
	await mockTick();
	expect(push.mock.calls[0][2]).toContain('09:00');
});

it('the second run of the day sends only what the first one could not', async () => {
	db.seed('userAccount', {id: 'u2', settings: {locale: 'en'}});
	addState();
	addState({user_id: 'u2'});
	db.prisma.wcaCompetitionCountdownNotified.create.mockRejectedValueOnce(new Error('connection lost'));
	await mockTick();
	expect(push).toHaveBeenCalledTimes(1);
	await mockTick();
	expect(push.mock.calls.map((c) => c[0]).sort()).toEqual(['u1', 'u2']);
});

it('one reminder for a follower of three people, counting those still coming', async () => {
	for (const n of [7, 8, 9]) {
		db.seed('competitionFollow', {user_id: 'u1', competition_id: 'zkt-bursa-open', followed_registrant_id: n, followed_name: `P${n}`});
	}
	zktWcif.mockResolvedValue(wcif(3, {persons: [person({}), person({registrantId: 8})]}));
	await mockTick();
	expect(push).toHaveBeenCalledTimes(1);
	expect(push.mock.calls[0][2]).toContain('2');
});

it('an unreadable WCIF still reminds, by the name and date already known', async () => {
	addState();
	db.seed('competitionLifecycleWatch', {competition_id: 'Comp2026', name: 'Bursa Open 2026', start_date: utcDay(3), end_date: utcDay(3)});
	wcaWcif.mockResolvedValue(null);
	await mockTick();
	expect(push.mock.calls[0][1]).toBe('3 gün sonra: Bursa Open 2026');
});

it('without Pro a follow is not counted down to, your own competition is', async () => {
	db.rows('userAccount')[0].pro_expires_at = utcDay(-1);
	db.seed('competitionFollow', {user_id: 'u1', competition_id: 'Comp2026', followed_registrant_id: 7, followed_name: 'Ali Yılmaz'});
	await mockTick();
	expect(push).not.toHaveBeenCalled();
	addState();
	await mockTick();
	expect(push).toHaveBeenCalledTimes(1);
	expect(push.mock.calls[0][3].type).toBe('wca_competition_countdown');
});
