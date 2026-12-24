import {createCompetitionDb} from '../../__test__/fake_db';
import {getPrisma} from '../../database';
import {sendPushToUser} from '../push';
import {acquireRedisLock} from '../redis';
import {getWcaLiveData, fetchLiveRoundResults, fetchLiveRoundStates} from '../WcaLiveService';
import {archiveCompetition} from '../CompetitionArchiveService';
import {initWcaCompetitionNotificationCronJob} from '../cron_wca_notifications';

// Drives whole ticks of the per-minute result / round-finished cron against an
// in-memory database. Only the outside world is faked: the live sources, push,
// Redis and the archive writer.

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
}));
jest.mock('../push', () => ({sendPushToUser: jest.fn()}));
jest.mock('../CompetitionArchiveService', () => ({archiveCompetition: jest.fn()}));
jest.mock('../WcaLiveService', () => ({
	...jest.requireActual('../WcaLiveService'),
	getWcaLiveData: jest.fn(),
	fetchLiveRoundResults: jest.fn(),
	fetchLiveRoundStates: jest.fn(),
}));

const push = sendPushToUser as jest.Mock;
const liveData = getWcaLiveData as jest.Mock;
const roundResults = fetchLiveRoundResults as jest.Mock;
const roundStates = fetchLiveRoundStates as jest.Mock;

const DAY = 24 * 60 * 60 * 1000;
const utcDay = (offset: number) => new Date(new Date(Date.now() + offset * DAY).toISOString().slice(0, 10) + 'T00:00:00.000Z');

let db: ReturnType<typeof createCompetitionDb>;

function addUser(id: string, locale = 'tr', membership: any = {is_pro: true}) {
	return db.seed('userAccount', {id, settings: {locale}, ...membership});
}
function addState(over: any) {
	return db.seed('wcaCompetitionNotificationState', {
		competition_id: 'Comp2026',
		wca_id: '',
		person_name: '',
		start_date: utcDay(0),
		end_date: utcDay(0),
		...over,
	});
}
function addFollow(over: any) {
	return db.seed('competitionFollow', {
		competition_id: 'Comp2026',
		followed_registrant_id: 1,
		followed_name: 'Someone',
		...over,
	});
}
const addWatch = (from: number, to: number, competition_id = 'Comp2026') =>
	db.seed('competitionLifecycleWatch', {competition_id, name: 'Comp 2026', start_date: utcDay(from), end_date: utcDay(to)});
const row = (over: any) => ({
	ranking: 1,
	best: 1000,
	average: 1200,
	attempts: [1000, 1100, 1200, 1300, 1400].map((result) => ({result})),
	personName: 'Ali Yılmaz',
	personLiveId: 'p1',
	advancing: false,
	advancingQuestionable: false,
	...over,
});
const round = (over: any = {}) => ({
	roundActivityCode: 'x',
	roundName: '',
	active: true,
	finished: false,
	numberOfAttempts: 5,
	sortBy: 'average',
	results: [row({})],
	...over,
});
const live = (over: any = {}) => ({
	compId: '1',
	competitors: [],
	roundMap: [{activityCode: '333-r1', liveRoundId: '10'}],
	...over,
});
const pushesTo = (userId: string) => push.mock.calls.filter((c) => c[0] === userId);

beforeEach(() => {
	jest.clearAllMocks();
	process.env.PRO_ENABLED = 'true';
	db = createCompetitionDb();
	(getPrisma as jest.Mock).mockReturnValue(db.prisma);
	(acquireRedisLock as jest.Mock).mockResolvedValue({release: jest.fn()});
	(archiveCompetition as jest.Mock).mockResolvedValue({success: true});
	push.mockResolvedValue(undefined);
	liveData.mockResolvedValue(live());
	roundStates.mockResolvedValue(null);
	roundResults.mockResolvedValue(round());
	initWcaCompetitionNotificationCronJob();
});

describe('the right person', () => {
	it('a namesake with their own WCA ID never triggers my push', async () => {
		addUser('u1');
		addState({user_id: 'u1', wca_id: '2020YILM01', person_name: 'Ali Yılmaz'});
		roundResults.mockResolvedValue(round({results: [row({personWcaId: '2023YILM09'})]}));
		await mockTick();
		expect(push).not.toHaveBeenCalled();
	});

	it('a ZKT competitor is matched by their own entry when two people share a name', async () => {
		addUser('u1');
		addUser('u2');
		// Two members called Ali Yılmaz, registrations 7 and 9.
		addState({user_id: 'u1', competition_id: 'zkt-bursa', person_name: 'Ali Yılmaz'});
		addState({user_id: 'u2', competition_id: 'zkt-bursa', person_name: 'Ali Yılmaz'});
		db.seed('competitionLifecycleState', {user_id: 'u1', competition_id: 'zkt-bursa', registrant_id: 7});
		db.seed('competitionLifecycleState', {user_id: 'u2', competition_id: 'zkt-bursa', registrant_id: 9});
		liveData.mockResolvedValue(
			live({
				competitors: [
					{wcaId: null, liveId: '7', personKey: 'key7', name: 'Ali Yılmaz'},
					{wcaId: null, liveId: '9', personKey: 'key9', name: 'Ali Yılmaz'},
				],
			})
		);
		roundResults.mockResolvedValue(round({results: [row({personLiveId: 'key7'})]}));
		await mockTick();
		expect(pushesTo('u1')).toHaveLength(1);
		expect(pushesTo('u2')).toHaveLength(0);
	});

	it('an older ZKT row without a registrant id still matches by a name nobody else carries', async () => {
		addUser('u1');
		addState({user_id: 'u1', competition_id: 'zkt-bursa', person_name: 'Ali Yılmaz'});
		liveData.mockResolvedValue(live({competitors: [{wcaId: null, liveId: '7', personKey: 'key7', name: 'Ali Yılmaz'}]}));
		roundResults.mockResolvedValue(round({results: [row({personLiveId: 'key7'})]}));
		await mockTick();
		expect(pushesTo('u1')).toHaveLength(1);
	});

	it('a follower of one namesake does not hear about the other', async () => {
		addUser('fan');
		addFollow({user_id: 'fan', followed_wca_id: '2020YILM01', followed_name: 'Ali Yılmaz'});
		roundResults.mockResolvedValue(round({results: [row({personWcaId: '2023YILM09'})]}));
		await mockTick();
		expect(push).not.toHaveBeenCalled();
	});

	it('a followed newcomer without a WCA ID is found by name', async () => {
		addUser('fan');
		addFollow({user_id: 'fan', followed_name: 'Ali Yılmaz'});
		await mockTick();
		expect(pushesTo('fan')).toHaveLength(1);
	});
});

describe('once', () => {
	it('a second tick sends nothing again', async () => {
		addUser('u1');
		addState({user_id: 'u1', wca_id: '2020YILM01'});
		roundResults.mockResolvedValue(round({finished: true, active: false, results: [row({personWcaId: '2020YILM01'})]}));
		await mockTick();
		expect(pushesTo('u1')).toHaveLength(2); // result, round finished
		await mockTick();
		expect(pushesTo('u1')).toHaveLength(2);
	});

	it('two overlapping ticks (a slow WCA outlives the lock) send one push', async () => {
		addUser('u1');
		addState({user_id: 'u1', wca_id: '2020YILM01'});
		roundResults.mockResolvedValue(round({results: [row({personWcaId: '2020YILM01'})]}));
		push.mockImplementation(() => new Promise((r) => setTimeout(r, 20)));
		await Promise.all([mockTick(), mockTick()]);
		expect(pushesTo('u1')).toHaveLength(1);
	});

	it('a database hiccup while marking does not repeat the push on the next tick', async () => {
		addUser('u1');
		addState({user_id: 'u1', wca_id: '2020YILM01'});
		roundResults.mockResolvedValue(round({results: [row({personWcaId: '2020YILM01'})]}));
		for (const fn of ['upsert', 'updateMany'] as const) {
			db.prisma.wcaCompetitionNotifiedRound[fn].mockRejectedValueOnce(new Error('connection lost'));
		}
		await mockTick();
		await mockTick();
		expect(pushesTo('u1')).toHaveLength(1);
	});
});

it('another server that got there first is not repeated', async () => {
	addUser('u1');
	const state = addState({user_id: 'u1', wca_id: '2020YILM01'});
	// It marks the round after this tick has read its rows.
	roundResults.mockImplementation(async () => {
		db.seed('wcaCompetitionNotifiedRound', {state_id: state.id, activity_code: '333-r1', result_notified: true, finish_notified: false});
		return round({results: [row({personWcaId: '2020YILM01'})]});
	});
	await mockTick();
	expect(push).not.toHaveBeenCalled();
});

describe('only competitions going on now', () => {
	it('a followed competition that ended weeks ago is left alone', async () => {
		addUser('fan');
		addFollow({user_id: 'fan', followed_name: 'Ali Yılmaz'});
		addWatch(-40, -39);
		await mockTick();
		expect(liveData).not.toHaveBeenCalled();
		expect(archiveCompetition).not.toHaveBeenCalled();
	});

	it('a followed competition weeks ahead is left alone', async () => {
		addUser('fan');
		addFollow({user_id: 'fan', followed_name: 'Ali Yılmaz'});
		addWatch(40, 41);
		await mockTick();
		expect(liveData).not.toHaveBeenCalled();
	});
});

describe('rounds worth reading', () => {
	const threeRounds = [1, 2, 3].map((n) => ({activityCode: `333-r${n}`, liveRoundId: String(n)}));
	const standing = (...s: string[]) =>
		Object.fromEntries(s.map((x, i) => [String(i + 1), {started: x !== 'ahead', finished: x === 'finished'}]));

	it('reads a finished round once and one that has not started never', async () => {
		addUser('u1');
		addState({user_id: 'u1', competition_id: 'Reads2026', wca_id: '2020YILM01'});
		liveData.mockResolvedValue(live({roundMap: threeRounds}));
		roundStates.mockResolvedValue(standing('finished', 'open', 'ahead'));
		roundResults.mockImplementation(async (id: string) => round({finished: id === '1', results: []}));
		for (let i = 0; i < 3; i++) await mockTick();
		const read = roundResults.mock.calls.map((c) => c[0]);
		expect(read).toEqual(['1', '2', '2', '2']);
	});

	it('a finished round that is reopened is read again', async () => {
		addUser('u1');
		addState({user_id: 'u1', competition_id: 'Reopened2026', wca_id: '2020YILM01'});
		roundStates.mockResolvedValue({'10': {started: true, finished: true}});
		roundResults.mockResolvedValue(round({finished: true, results: []}));
		await mockTick();
		roundStates.mockResolvedValue({'10': {started: true, finished: false}});
		roundResults.mockResolvedValue(round({results: [row({personWcaId: '2020YILM01'})]}));
		await mockTick();
		expect(pushesTo('u1')).toHaveLength(1);
	});

	it('a notification that could not be claimed keeps its finished round open for the next tick', async () => {
		addUser('u1');
		addState({user_id: 'u1', competition_id: 'Hiccup2026', wca_id: '2020YILM01'});
		roundStates.mockResolvedValue({'10': {started: true, finished: true}});
		roundResults.mockResolvedValue(round({finished: true, results: [row({personWcaId: '2020YILM01'})]}));
		db.prisma.wcaCompetitionNotifiedRound.updateMany.mockRejectedValueOnce(new Error('connection lost'));
		await mockTick();
		await mockTick();
		expect(pushesTo('u1')).toHaveLength(2);
	});
});

describe('the right text and page', () => {
	const bodyFor = async (activityCode: string, over: any, numberOfAttempts = 3) => {
		addUser('u1');
		addState({user_id: 'u1', wca_id: '2020YILM01'});
		liveData.mockResolvedValue(live({roundMap: [{activityCode, liveRoundId: '10'}]}));
		roundResults.mockResolvedValue(round({numberOfAttempts, results: [row({personWcaId: '2020YILM01', ...over})]}));
		await mockTick();
		return pushesTo('u1')[0][2] as string;
	};

	it('an FMC single is a move count, its mean has two decimals', async () => {
		const body = await bodyFor('333fm-r1', {best: 28, average: 2933});
		expect(body).toContain('28');
		expect(body).not.toContain('0.28');
		expect(body).toContain('29.33');
	});

	it('a Multi-Blind result is read out, not sent as the raw WCA number', async () => {
		const body = await bodyFor('333mbf-r1', {best: 960360001, average: 0}, 1);
		expect(body).not.toContain('960360001');
		expect(body).toContain('4/5');
	});

	it('someone who never turned up is not told they finished 0th', async () => {
		addUser('u1');
		addState({user_id: 'u1', wca_id: '2020YILM01'});
		roundResults.mockResolvedValue(
			round({finished: true, results: [row({personWcaId: '2020YILM01', ranking: undefined, best: 0, average: 0, attempts: []})]})
		);
		await mockTick();
		expect(push).not.toHaveBeenCalled();
	});

	it('every push carries the round page as a relative link', async () => {
		addUser('u1');
		addUser('fan');
		addState({user_id: 'u1', wca_id: '2020YILM01'});
		addFollow({user_id: 'fan', followed_wca_id: '2020YILM01'});
		roundResults.mockResolvedValue(round({finished: true, results: [row({personWcaId: '2020YILM01'})]}));
		await mockTick();
		expect(push).toHaveBeenCalledTimes(4);
		for (const call of push.mock.calls) expect(call[3].link).toBe('/competitions/Comp2026/wca-live/333/1');
	});
});

describe('archive', () => {
	it('a finished competition is not archived again on every tick', async () => {
		addUser('u1');
		addState({user_id: 'u1', competition_id: 'Archive2026', wca_id: '2020YILM01'});
		roundResults.mockResolvedValue(round({finished: true, results: [row({personWcaId: '2020YILM01'})]}));
		await mockTick();
		await mockTick();
		await mockTick();
		expect(archiveCompetition).toHaveBeenCalledTimes(1);
	});

	it('a competition without a single round yet is not "all finished"', async () => {
		addUser('u1');
		addState({user_id: 'u1', wca_id: '2020YILM01'});
		liveData.mockResolvedValue(live({roundMap: []}));
		await mockTick();
		expect(archiveCompetition).not.toHaveBeenCalled();
	});
});

describe('someone who started watching while the live source was down', () => {
	const PENDING = {activity_code: 'baseline-pending', result_notified: true, finish_notified: true};
	const twoRounds = () =>
		live({roundMap: [{activityCode: '333-r1', liveRoundId: '10'}, {activityCode: '222-r1', liveRoundId: '20'}]});
	const only = (...ids: string[]) =>
		roundResults.mockImplementation(async (id: string) => round({finished: true, results: ids.includes(id) ? [row({personWcaId: '2020ALIY01'})] : []}));

	it.each(['registrant', 'follower'])('%s: old results stay quiet, the next one is announced', async (kind) => {
		addUser('u1');
		if (kind === 'registrant') addState({user_id: 'u1', wca_id: '2020ALIY01', notified_rounds: {create: [PENDING]}});
		else addFollow({user_id: 'u1', followed_wca_id: '2020ALIY01', notified_rounds: {create: [PENDING]}});
		addWatch(0, 0);
		liveData.mockResolvedValue(twoRounds());

		roundResults.mockRejectedValue(new Error('429'));
		await mockTick();
		only('10');
		await mockTick();
		await mockTick();
		expect(pushesTo('u1')).toHaveLength(0);

		only('10', '20');
		roundStates.mockResolvedValue({'20': {started: true, finished: false}});
		await mockTick();
		expect(pushesTo('u1').length).toBeGreaterThan(0);
		expect(pushesTo('u1').every((c) => c[3].eventId === '222')).toBe(true);
	});
});

describe('following is Pro', () => {
	const past = () => new Date(Date.now() - DAY);
	const twoEvents = () =>
		liveData.mockResolvedValue(
			live({roundMap: [{activityCode: '333-r1', liveRoundId: '10'}, {activityCode: '222-r1', liveRoundId: '20'}]})
		);
	const inRounds = (...ids: string[]) =>
		roundResults.mockImplementation(async (id: string) => round({finished: true, results: ids.includes(id) ? [row({personWcaId: '2020ALIY01'})] : []}));
	const fan = (membership: any) => {
		addWatch(0, 0);
		const user = addUser('fan', 'tr', membership);
		addFollow({user_id: 'fan', followed_wca_id: '2020ALIY01'});
		return user;
	};

	it.each([
		['Pro', {is_pro: true, pro_expires_at: null}, 2],
		['Premium', {is_premium: true}, 2],
		['Pro that ran out, not cleared yet', {is_pro: true, pro_expires_at: past()}, 0],
		['no Pro any more', {is_pro: false}, 0],
	])('%s', async (_name, membership, pushes) => {
		fan(membership);
		twoEvents();
		inRounds('10');
		await mockTick();
		expect(pushesTo('fan')).toHaveLength(pushes);
		expect(db.rows('competitionFollow')).toHaveLength(1);
	});

	it('a renewal brings the next result, not the ones in between', async () => {
		const user = fan({is_pro: true, pro_expires_at: past()});
		twoEvents();
		inRounds('10');
		await mockTick();
		user.pro_expires_at = new Date(Date.now() + 30 * DAY);
		await mockTick();
		expect(pushesTo('fan')).toHaveLength(0);
		roundStates.mockResolvedValue({'20': {started: true, finished: false}});
		inRounds('10', '20');
		await mockTick();
		expect(pushesTo('fan').map((c) => c[3].eventId)).toEqual(['222', '222']);
	});

	it('your own result does not need Pro', async () => {
		addUser('u1', 'tr', {is_pro: false});
		addState({user_id: 'u1', wca_id: '2020ALIY01'});
		inRounds('10');
		await mockTick();
		expect(pushesTo('u1')).toHaveLength(2);
	});
});
