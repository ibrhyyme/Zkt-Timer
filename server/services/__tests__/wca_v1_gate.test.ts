// A module of its own: `open` and `get` are globals otherwise.
export {};


// The one door to WCA's live API: what goes out, what is reused and what a
// refusal leaves on the screen. WCA and Redis are in memory, time is ours.

jest.mock('axios');
jest.mock('../logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
const mockStore = new Map<string, {v: string; until: number}>();
jest.mock('../redis', () => {
	const live = (key: string) => {
		const e = mockStore.get(key);
		return e && e.until > Date.now() ? e : null;
	};
	const get = async ({key}: any) => live(key)?.v ?? null;
	const set = async ({key}: any, v: string, ttl: number) => void mockStore.set(key, {v, until: Date.now() + ttl * 1000});
	return {
		...jest.requireActual('../redis'),
		getValueFromRedis: get,
		setKeyInRedis: set,
		getKeyTTLFromRedis: async ({key}: any) => (live(key) ? Math.ceil((live(key)!.until - Date.now()) / 1000) : -2),
		fetchDataFromCache: async (k: any, fn: any, ttl: number) => {
			const hit = await get(k);
			if (hit) return JSON.parse(hit);
			const v = await fn();
			await set(k, JSON.stringify(v), ttl);
			return v;
		},
	};
});

let get: jest.Mock;
let fetchV1Records: typeof import('../WcaV1LiveService').fetchV1Records;
let fetchV1RoundResults: typeof import('../WcaV1LiveService').fetchV1RoundResults;
let fetchV1RoundView: typeof import('../WcaV1LiveService').fetchV1RoundView;
let now = Date.parse('2026-12-12T10:00:00Z');
const later = (seconds: number) => (now += seconds * 1000);

let rounds: any[];
let refuse: number | null;
const open = (id: string, completed = 0) => ({id, state: 'open', completed_competitors: completed, total_competitors: 20});
const roundCalls = () => get.mock.calls.filter(([url]) => /rounds\/./.test(url)).length;
const ID = 'wcav1:Comp2026:333-r1';

beforeEach(() => {
	jest.spyOn(Date, 'now').mockImplementation(() => now);
	// A fresh gate each time: its budget and backoff live in the module.
	jest.resetModules();
	get = require('axios').get;
	jest.spyOn(require('../WcaApiService').WcaApiService, 'readCompetitionWcif').mockResolvedValue(null);
	({fetchV1Records, fetchV1RoundResults, fetchV1RoundView} = require('../WcaV1LiveService'));
	mockStore.clear();
	refuse = null;
	rounds = [open('333-r1', 3)];
	get.mockImplementation(async (url: string) => {
		if (refuse) throw Object.assign(new Error(`status ${refuse}`), {response: {status: refuse, headers: {}}});
		const round = url.match(/rounds\/(.+)$/)?.[1];
		if (!round) return {data: {rounds}};
		const info = rounds.find((r) => r.id === round);
		return {
			data: {
				id: round,
				competitors: [{id: 1, name: 'Ali', country_iso2: 'TR', registrant_id: 1}],
				results: [{registration_id: 1, best: 500 + info.completed_competitors, average: 0, attempts: [], single_record_tag: 'NR'}],
			},
		};
	});
});

it('a round that did not move is not read again, one that did is', async () => {
	await fetchV1RoundResults(ID);
	later(60);
	await fetchV1RoundResults(ID);
	expect(roundCalls()).toBe(1);
	rounds = [open('333-r1', 4)];
	later(60);
	await fetchV1RoundResults(ID);
	expect(roundCalls()).toBe(2);
});

it('a refusal leaves the last known results on the screen', async () => {
	const before = await fetchV1RoundView(ID);
	expect(before.results).toHaveLength(1);
	later(60);
	refuse = 429;
	expect(await fetchV1RoundView(ID)).toEqual(before);
});

it('after a 429 nothing goes out for half a minute, then it does again', async () => {
	await fetchV1RoundView(ID);
	later(60);
	refuse = 429;
	await fetchV1RoundView(ID);
	const sent = get.mock.calls.length;
	later(20);
	await fetchV1RoundView(ID);
	expect(get.mock.calls.length).toBe(sent);
	refuse = null;
	later(15);
	await fetchV1RoundView(ID);
	expect(get.mock.calls.length).toBeGreaterThan(sent);
});

it('a pause another server ran into holds here too', async () => {
	mockStore.set('cd:wca:wcif#v1pause', {v: '1', until: now + 30_000});
	await expect(fetchV1RoundResults(ID)).rejects.toThrow();
	expect(get).not.toHaveBeenCalled();
});

it('a round is finished only once its final results are read', async () => {
	await fetchV1RoundResults(ID);
	rounds = [{...rounds[0], state: 'locked', completed_competitors: 20}];
	later(60);
	get.mockImplementationOnce(async () => ({data: {rounds}}));
	get.mockImplementationOnce(async () => {
		throw Object.assign(new Error('timeout'), {code: 'ECONNABORTED'});
	});
	expect((await fetchV1RoundResults(ID))!.finished).toBe(false);
	later(60);
	expect((await fetchV1RoundResults(ID))!.finished).toBe(true);
});

describe('the record radar', () => {
	const COMP = 'wcav1:Comp2026';

	it('asks for no round nobody has finished a card in, and for no unchanged one', async () => {
		rounds = [open('333-r1', 3), open('222-r1', 0), {id: '333-r2', state: 'pending'}];
		expect((await fetchV1Records(COMP)).records).toHaveLength(1);
		later(180);
		expect((await fetchV1Records(COMP)).records).toHaveLength(1);
		expect(roundCalls()).toBe(1);
	});

	it('says so when a round never read could not be', async () => {
		rounds = [open('333-r1', 3), open('222-r1', 3)];
		const serve = get.getMockImplementation()!;
		get.mockImplementation(async (url: string, ...rest: any[]) => {
			if (url.endsWith('222-r1')) throw Object.assign(new Error('boom'), {response: {status: 500}});
			return serve(url, ...rest);
		});
		const {records, complete} = await fetchV1Records(COMP);
		expect(records).toHaveLength(1);
		expect(complete).toBe(false);
	});

	it('leaves room for an open screen', async () => {
		rounds = Array.from({length: 60}, (_, i) => open(`333-r${i + 1}`, 3));
		await expect(fetchV1Records(COMP)).rejects.toMatchObject({reason: 'budget'});
		expect(get.mock.calls.length).toBeLessThanOrEqual(19);
		expect((await fetchV1RoundView('wcav1:Comp2026:333-r55')).results).toHaveLength(1);
	});
});
