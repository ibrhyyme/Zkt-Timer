import {createCompetitionDb} from '../../__test__/fake_db';
import {getPrisma} from '../../database';
import {sendPushToUser} from '../push';
import {WcaApiService} from '../WcaApiService';
import {fetchCompetitionRecords} from '../WcaLiveService';
import {ZktFederationService} from '../ZktFederationService';
import {FederationUnavailableError} from '../zkt_federation_cache';
import {initWcaRecordRadarCronJob} from '../cron_wca_records';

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
	acquireRedisLock: async () => ({release: async () => {}}),
	fetchDataFromCache: (_k: any, fn: any) => fn(),
}));
jest.mock('../push', () => ({sendPushToUser: jest.fn().mockResolvedValue(undefined)}));
jest.mock('../WcaLiveService', () => ({
	...jest.requireActual('../WcaLiveService'),
	getWcaLiveData: jest.fn().mockResolvedValue({compId: '1', competitors: [], roundMap: []}),
	fetchCompetitionRecords: jest.fn(),
}));

const records = fetchCompetitionRecords as jest.Mock;
const today = new Date().toISOString().slice(0, 10);
const record = {type: 'single', tag: 'NR', eventId: '333', attemptResult: 500, personName: 'Ali', personCountryIso2: 'TR', roundNumber: 1};

beforeEach(() => {
	jest.clearAllMocks();
	const db = createCompetitionDb();
	(getPrisma as jest.Mock).mockReturnValue(db.prisma);
	db.seed('userAccount', {id: 'u1', settings: {locale: 'tr'}});
	db.seed('recordWatch', {user_id: 'u1', enabled: true, events: ['333'], scope: 'NR', region: 'TR'});
	jest
		.spyOn(WcaApiService, 'fetchUpcomingCompetitions')
		.mockResolvedValue([{id: 'Comp2026', name: 'Comp', start_date: today, end_date: today, event_ids: ['333']}]);
	// The NR/TR watch has the ZKT scan run too: without this it asks the live site.
	jest
		.spyOn(ZktFederationService, 'fetchCompetitions')
		.mockResolvedValue({items: [], total: 0, hasMore: false, page: 0, pageSize: 100});
	initWcaRecordRadarCronJob();
});

it('the first record of a competition watched from the start is announced', async () => {
	records.mockResolvedValue({records: [], complete: true});
	await mockTick();
	records.mockResolvedValue({records: [record], complete: true});
	await mockTick();
	await mockTick();
	expect(sendPushToUser).toHaveBeenCalledTimes(1);
});

it('records already there at first sight are not news', async () => {
	records.mockResolvedValue({records: [record], complete: true});
	await mockTick();
	await mockTick();
	expect(sendPushToUser).not.toHaveBeenCalled();
});

it('a first look that missed a round is not the baseline', async () => {
	records.mockResolvedValue({records: [], complete: false});
	await mockTick();
	records.mockResolvedValue({records: [record], complete: true});
	await mockTick();
	await mockTick();
	expect(sendPushToUser).not.toHaveBeenCalled();
});

it('waits for the request budget instead of skipping the competition', async () => {
	records.mockResolvedValue({records: [], complete: true});
	await mockTick();
	records
		.mockRejectedValueOnce(new FederationUnavailableError('budget', 0.01))
		.mockResolvedValue({records: [record], complete: true});
	await mockTick();
	expect(sendPushToUser).toHaveBeenCalledTimes(1);
});
