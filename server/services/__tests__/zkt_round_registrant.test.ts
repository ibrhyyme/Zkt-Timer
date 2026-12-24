import 'reflect-metadata';
import {ZktFederationService} from '../ZktFederationService';
import {setPollerIOGetter, subscribeRound, unsubscribeAllRounds} from '../WcaLivePoller';
import {WcaScheduleResolver} from '../../resolvers/WcaSchedule.resolver';

// Both ways a ZKT round reaches a phone, the query and the live update, on the real services.
jest.mock('../../database', () => ({getPrisma: () => ({archivedWcaCompetition: {findUnique: async () => null}})}));
jest.mock('../search', () => ({}));
jest.mock('../logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
const mockStore = new Map<string, string>();
jest.mock('../redis', () => ({
	...jest.requireActual('../redis'),
	fetchDataFromCache: async ({key}: any, read: () => Promise<any>) => {
		if (!mockStore.has(key)) mockStore.set(key, JSON.stringify(await read()));
		return JSON.parse(mockStore.get(key));
	},
}));
jest.mock('../ZktFederationService', () => ({
	ZktFederationService: {fetchRoundResults: jest.fn(), fetchRoundResultsFresh: jest.fn(), fetchCompetitionDetail: jest.fn()},
}));

const federation = ZktFederationService as unknown as Record<string, jest.Mock>;
const namesake = (id: string) => ({id, name: 'Can Su', wcaId: null as string | null, country: 'TR'});
const round = {
	eventId: '333',
	roundNumber: 1,
	format: 'AO5',
	status: 'ACTIVE',
	results: ['aaa', 'bbb', 'gone'].map((id, i) => ({competitor: namesake(id), ranking: i + 1, best: 900, average: 1000, attempts: [900]})),
	liveEntries: ['bbb', 'aaa', 'gone'].map((id) => ({competitor: namesake(id), attempts: [900], done: 1, expected: 5})),
};
const numbers = (view: any) => ({
	results: view.results.map((r: any) => [r.personLiveId, r.personRegistrantId]),
	liveEntries: view.liveEntries.map((r: any) => [r.personLiveId, r.personRegistrantId]),
});

const ask = () => new WcaScheduleResolver().wcaLiveRoundResults({competitionId: 'zkt-Prova', liveRoundId: 'r1'} as any);
async function nextUpdate() {
	const emitted: any[] = [];
	setPollerIOGetter(() => ({to: () => ({emit: (_event: string, data: any) => emitted.push(data)})}));
	subscribeRound('s1', 'zkt-Prova', 'r1');
	jest.advanceTimersByTime(7000);
	for (let i = 0; i < 40; i++) await Promise.resolve();
	return emitted[0];
}

beforeEach(() => {
	jest.useFakeTimers({doNotFake: ['performance']} as any);
	mockStore.clear();
	federation.fetchRoundResults.mockReset().mockResolvedValue(round);
	federation.fetchRoundResultsFresh.mockReset().mockResolvedValue(round);
	federation.fetchCompetitionDetail.mockReset().mockResolvedValue({
		competitors: [
			{...namesake('aaa'), registrationNumber: 4},
			{...namesake('bbb'), registrationNumber: 17},
		],
	});
});
afterEach(() => {
	unsubscribeAllRounds('s1');
	jest.useRealTimers();
});

it('two namesakes carry their own registration numbers, the same in the query and the live update', async () => {
	const expected = {
		results: [['aaa', 4], ['bbb', 17], ['gone', undefined]],
		liveEntries: [['bbb', 17], ['aaa', 4], ['gone', undefined]],
	};
	expect(numbers(await ask())).toEqual(expected);
	expect(numbers(await nextUpdate())).toEqual(expected);
	expect(federation.fetchCompetitionDetail).toHaveBeenCalledTimes(1);
});

it('a competitor without a registration number has none here either', async () => {
	federation.fetchCompetitionDetail.mockResolvedValue({competitors: [{...namesake('aaa'), registrationNumber: null}]});
	expect(numbers(await ask()).results[0]).toEqual(['aaa', undefined]);
});

it('the round is still shown when the competitor list cannot be read', async () => {
	federation.fetchCompetitionDetail.mockRejectedValue(new Error('down'));
	const expected = [['aaa', undefined], ['bbb', undefined], ['gone', undefined]];
	expect(numbers(await ask()).results).toEqual(expected);
	expect(numbers(await nextUpdate()).results).toEqual(expected);
});
