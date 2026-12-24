import {createCompetitionDb} from '../../__test__/fake_db';
import {getPrisma} from '../../database';
import {ZktFederationService} from '../ZktFederationService';
import {WcaApiService} from '../WcaApiService';
import {fetchLiveRoundResults, fetchLiveRoundStates, getWcaLiveData} from '../WcaLiveService';
import {cleanupEndedCompetitions, ensureNotificationState} from '../WcaNotificationState';

jest.mock('../../database');
jest.mock('../logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
jest.mock('../redis', () => ({...jest.requireActual('../redis'), fetchDataFromCache: (_k: any, fn: any) => fn()}));
jest.mock('../ZktFederationService', () => ({ZktFederationService: {fetchWcif: jest.fn()}}));
jest.mock('../WcaLiveService', () => ({getWcaLiveData: jest.fn(), fetchLiveRoundResults: jest.fn(), fetchLiveRoundStates: jest.fn()}));

const liveData = getWcaLiveData as jest.Mock;
const roundResults = fetchLiveRoundResults as jest.Mock;
const wcaWcif = jest.spyOn(WcaApiService, 'fetchCompetitionWcif');
const DAY = 24 * 60 * 60 * 1000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
const utcDay = (offset: number) => new Date(`${day(offset)}T00:00:00.000Z`);

const row = (over: any = {}) => ({
	ranking: 1, best: 900, average: 1000, personName: 'Ali Yılmaz', personLiveId: 'key7',
	attempts: [1, 2, 3, 4, 5].map(() => ({result: 1000})), ...over,
});
const round = (over: any = {}) => ({finished: false, numberOfAttempts: 5, results: [row()], ...over});
const zktLive = (...rounds: string[]) => ({
	compId: 'zkt-bursa',
	competitors: [{wcaId: null, liveId: '7', personKey: 'key7', name: 'Ali Yılmaz'}],
	roundMap: rounds.map((liveRoundId) => ({activityCode: '333-r1', liveRoundId})),
});

let db: ReturnType<typeof createCompetitionDb>;
beforeEach(() => {
	jest.clearAllMocks();
	db = createCompetitionDb();
	(getPrisma as jest.Mock).mockReturnValue(db.prisma);
	(fetchLiveRoundStates as jest.Mock).mockResolvedValue(null);
	(ZktFederationService.fetchWcif as jest.Mock).mockResolvedValue(null);
	wcaWcif.mockResolvedValue(null);
});

describe('starting to watch a registrant', () => {
	const start = () => ensureNotificationState('u1', 'zkt-bursa', {registrantId: 7, name: 'Ali Yılmaz'}, day(0), 2);
	const known = () => db.rows('wcaCompetitionNotifiedRound').map(({result_notified, finish_notified}) => ({result_notified, finish_notified}));

	it('what already happened to them is not news', async () => {
		liveData.mockResolvedValue(zktLive('a'));
		roundResults.mockResolvedValue(round({finished: true}));
		await start();
		expect(known()).toEqual([{result_notified: true, finish_notified: true}]);
	});

	it('a half-filled card is still to come', async () => {
		liveData.mockResolvedValue(zktLive('a'));
		roundResults.mockResolvedValue(round({results: [row({attempts: [{result: 900}]})]}));
		await start();
		expect(db.rows('wcaCompetitionNotificationState')).toHaveLength(1);
		expect(known()).toEqual([]);
	});

	it('the first day of a day-split event being over does not silence the second', async () => {
		liveData.mockResolvedValue(zktLive('day1', 'day2'));
		roundResults.mockImplementation(async (id: string) =>
			id === 'day1' ? round({finished: true, results: [row({personLiveId: 'key1', personName: 'Someone'})]}) : round({results: []})
		);
		await start();
		expect(known()).toEqual([]);
	});

	it('a live source that is down leaves the row pending, not empty', async () => {
		liveData.mockRejectedValue(new Error('429'));
		await start();
		expect(db.rows('wcaCompetitionNotifiedRound').map((r) => r.activity_code)).toEqual(['baseline-pending']);
	});

	it('a competition still ahead is not looked up', async () => {
		liveData.mockRejectedValue(new Error('429'));
		await ensureNotificationState('u1', 'zkt-bursa', {registrantId: 7, name: 'Ali Yılmaz'}, day(20), 2);
		expect(liveData).not.toHaveBeenCalled();
		expect(db.rows('wcaCompetitionNotificationState')).toHaveLength(1);
		expect(known()).toEqual([]);
	});

	it('two page views at once make one row', async () => {
		liveData.mockResolvedValue(null);
		await Promise.all([start(), start()]);
		expect(db.rows('wcaCompetitionNotificationState')).toHaveLength(1);
	});
});

describe('cleaning up', () => {
	const follow = (competition_id: string, ageDays: number) =>
		db.seed('competitionFollow', {user_id: 'u1', competition_id, followed_registrant_id: 1, followed_name: 'P', created_at: utcDay(-ageDays)});
	const watch = (competition_id: string, end: number) =>
		db.seed('competitionLifecycleWatch', {competition_id, name: competition_id, start_date: utcDay(end), end_date: utcDay(end)});
	const left = () => db.rows('competitionFollow').map((f) => f.competition_id).sort();

	it('a follow goes a week after its competition, however old it is', async () => {
		follow('Ahead', 90);
		watch('Ahead', 20);
		follow('Yesterday', 90);
		watch('Yesterday', -1);
		follow('Over', 12);
		watch('Over', -9);
		await cleanupEndedCompetitions();
		expect(left()).toEqual(['Ahead', 'Yesterday']);
	});

	it('an old follow whose date was never stored has it looked up, not guessed', async () => {
		follow('Ahead', 90);
		wcaWcif.mockResolvedValue({name: 'Ahead', schedule: {startDate: day(20), numberOfDays: 1}});
		await cleanupEndedCompetitions();
		expect(left()).toEqual(['Ahead']);
		expect(db.rows('competitionLifecycleWatch')[0].end_date).toEqual(utcDay(20));
	});

	it('a follow nobody knows a date for goes after 60 days', async () => {
		follow('Gone', 61);
		follow('Unknown', 5);
		await cleanupEndedCompetitions();
		expect(left()).toEqual(['Unknown']);
	});

	it('rows of a competition over a week ago go too', async () => {
		for (const end of [-9, -1]) {
			db.seed('wcaCompetitionNotificationState', {user_id: 'u1', competition_id: `C${end}`, start_date: utcDay(end), end_date: utcDay(end)});
		}
		await cleanupEndedCompetitions();
		expect(db.rows('wcaCompetitionNotificationState').map((s) => s.competition_id)).toEqual(['C-1']);
	});
});
