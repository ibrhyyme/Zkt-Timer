import 'reflect-metadata';
import {fetchLiveRoundView} from '../../services/WcaLiveService';
import {WcaScheduleResolver} from '../WcaSchedule.resolver';

jest.mock('../../services/logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
jest.mock('../../services/WcaLiveService', () => ({
	fetchLiveRoundView: jest.fn(),
	getWcaLiveData: jest.fn(),
	fetchRecentRecords: jest.fn(),
}));

// A Redis with a clock, so an entry's lifetime is part of what is tested.
let now = 0;
const store = new Map<string, {value: string; until: number}>();
const live = (key: string) => {
	const e = store.get(key);
	return e && e.until > now ? e.value : null;
};
const mockSet = (key: string, value: string, ttl = Infinity) => store.set(key, {value, until: now + ttl});
jest.mock('../../services/redis', () => ({
	...jest.requireActual('../../services/redis'),
	getValueFromRedis: async ({key}: any) => live(key),
	setKeyInRedis: async ({key}: any, value: string, ttl?: number) => void mockSet(key, value, ttl),
	deleteKeyInRedis: async ({key}: any) => void store.delete(key),
	setKeyIfAbsent: async ({key}: any, value: string, ttl: number) => {
		if (live(key) !== null) return false;
		mockSet(key, value, ttl);
		return true;
	},
}));

const KEY = 'cd:wca:wcif#liveround:Comp2026:10';
const fetchRound = fetchLiveRoundView as jest.Mock;
const round = (best: number, finished = false) => ({active: !finished, finished, results: [{best}]});
const ask = () => new WcaScheduleResolver().wcaLiveRoundResults({competitionId: 'Comp2026', liveRoundId: '10'} as any);

beforeEach(() => {
	now = 0;
	store.clear();
	fetchRound.mockReset();
});

it('a round corrected after it finished is not answered from the old copy for a day', async () => {
	fetchRound.mockResolvedValue(round(900, true));
	await ask();
	fetchRound.mockResolvedValue(round(800, true));
	now = 15 * 60;
	expect(((await ask()) as any).results[0].best).toBe(800);
});

it('a slow answer does not replace what the live poller stored meanwhile', async () => {
	let answer: (v: any) => void;
	fetchRound.mockReturnValue(new Promise((r) => (answer = r)));
	const asked = ask();
	await new Promise((r) => setImmediate(r));
	mockSet(KEY, JSON.stringify(round(800)), 60);
	answer(round(900));
	expect(((await asked) as any).results[0].best).toBe(800);
	expect(JSON.parse(live(KEY)).results[0].best).toBe(800);
});

it('an empty round is asked again next time', async () => {
	fetchRound.mockResolvedValue({active: true, finished: false, results: []});
	await ask();
	fetchRound.mockResolvedValue(round(900));
	expect(((await ask()) as any).results).toHaveLength(1);
});
