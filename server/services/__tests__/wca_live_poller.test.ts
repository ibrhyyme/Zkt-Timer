import {fetchLiveRoundView} from '../WcaLiveService';
import {ZktFederationService} from '../ZktFederationService';
import {listenForWcaLiveEvents, setPollerIOGetter, subscribeRound, unsubscribeAllRounds, unsubscribeRound} from '../WcaLivePoller';

jest.mock('../../database', () => ({getPrisma: () => ({archivedWcaCompetition: {findUnique: () => mockArchive()}})}));
jest.mock('../search', () => ({}));
jest.mock('../logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
jest.mock('../redis', () => ({...jest.requireActual('../redis'), setKeyInRedis: jest.fn().mockResolvedValue('OK')}));
jest.mock('../WcaLiveService', () => ({fetchLiveRoundView: jest.fn()}));
jest.mock('../ZktFederationService', () => ({ZktFederationService: {fetchRoundResultsFresh: jest.fn()}}));

const mockArchive = jest.fn();
const fetchRound = fetchLiveRoundView as jest.Mock;
const emitted: {to: string[]; event: string; data: any}[] = [];
const POLL = 7000;

const round = (over: any = {}) => ({active: true, finished: false, results: [{best: 900}], ...over});

// Let the promises a timer started settle.
async function advance(ms: number) {
	jest.advanceTimersByTime(ms);
	for (let i = 0; i < 20; i++) await Promise.resolve();
}

beforeEach(() => {
	jest.useFakeTimers({doNotFake: ['performance']} as any);
	emitted.length = 0;
	fetchRound.mockReset();
	mockArchive.mockReset().mockResolvedValue(null);
	(ZktFederationService.fetchRoundResultsFresh as jest.Mock).mockReset();
	setPollerIOGetter(() => ({to: (to: string[]) => ({emit: (event: string, data: any) => emitted.push({to, event, data})})}));
});
afterEach(() => {
	for (const s of ['s1', 's2', 'bad']) unsubscribeAllRounds(s);
	jest.useRealTimers();
});

it('tells the viewers a round finished even when no result changed with it', async () => {
	fetchRound.mockResolvedValue(round());
	subscribeRound('s1', 'Comp2026', '10');
	await advance(POLL);
	fetchRound.mockResolvedValue(round({active: false, finished: true}));
	await advance(POLL);
	expect(emitted.map((e) => e.data.finished)).toEqual([false, true]);
});

it('a finished round that is reopened reaches the viewer still watching it', async () => {
	fetchRound.mockResolvedValue(round({active: false, finished: true}));
	subscribeRound('s1', 'Comp2026', '10');
	await advance(POLL);
	fetchRound.mockResolvedValue(round({results: [{best: 800}]}));
	for (let i = 0; i < 12; i++) await advance(POLL);
	expect(emitted[emitted.length - 1].data).toMatchObject({finished: false, results: [{best: 800}]});
});

it('a finished round is asked about far less often', async () => {
	fetchRound.mockResolvedValue(round({active: false, finished: true}));
	subscribeRound('s1', 'Comp2026', '10');
	for (let i = 0; i < 60; i++) await advance(POLL); // 7 minutes
	expect(fetchRound.mock.calls.length).toBeLessThanOrEqual(9);
});

it.each([true, false])('a round of a competition long over is asked about once (finished: %s)', async (finished) => {
	mockArchive.mockResolvedValue({end_date: new Date('2024-05-01T00:00:00Z')});
	fetchRound.mockResolvedValue(round({active: !finished, finished}));
	subscribeRound('s1', 'Comp2024', '10');
	for (let i = 0; i < 60; i++) await advance(POLL);
	expect(fetchRound).toHaveBeenCalledTimes(1);
	expect(emitted).toHaveLength(1);
});

it('a competition of today that is archived already is still watched', async () => {
	mockArchive.mockResolvedValue({end_date: new Date(new Date().toISOString().slice(0, 10))});
	fetchRound.mockResolvedValue(round({active: false, finished: true}));
	subscribeRound('s1', 'Comp2026', '10');
	for (let i = 0; i < 20; i++) await advance(POLL);
	expect(fetchRound.mock.calls.length).toBeGreaterThan(1);
});

it('a slow source is not asked again while the last question is still open', async () => {
	fetchRound.mockReturnValue(new Promise(() => {}));
	subscribeRound('s1', 'Comp2026', '10');
	for (let i = 0; i < 5; i++) await advance(POLL);
	expect(fetchRound).toHaveBeenCalledTimes(1);
});

it('a subscription naming the wrong competition does not take the round away from everyone else', async () => {
	(ZktFederationService.fetchRoundResultsFresh as jest.Mock).mockResolvedValue(null);
	fetchRound.mockResolvedValue(round());
	subscribeRound('bad', 'zkt-nope', '10');
	subscribeRound('s1', 'Comp2026', '10');
	await advance(POLL);
	expect(emitted).toHaveLength(1);
});

it('one connection cannot make the server poll an unbounded number of rounds', async () => {
	fetchRound.mockResolvedValue(round());
	for (let i = 0; i < 200; i++) subscribeRound('bad', 'Comp2026', String(i));
	await advance(POLL);
	expect(fetchRound.mock.calls.length).toBeLessThanOrEqual(20);
});

it('ids that are not ids are ignored', async () => {
	fetchRound.mockResolvedValue(round());
	subscribeRound('bad', 'Comp2026', '10") { id } competitions { id } x: round(id: "1');
	subscribeRound('bad', '../../etc', '10');
	subscribeRound('bad', {} as any, ['10'] as any);
	await advance(POLL);
	expect(fetchRound).not.toHaveBeenCalled();
});

it('polling stops when the last viewer leaves', async () => {
	fetchRound.mockResolvedValue(round());
	subscribeRound('s1', 'Comp2026', '10');
	subscribeRound('s2', 'Comp2026', '10');
	unsubscribeRound('s1', '10');
	await advance(POLL);
	expect(fetchRound).toHaveBeenCalledTimes(1);
	unsubscribeRound('s2', '10');
	await advance(POLL * 3);
	expect(fetchRound).toHaveBeenCalledTimes(1);
});

it('names the round in every update, two rounds of a day-split event share one code', async () => {
	fetchRound.mockResolvedValue(round());
	subscribeRound('s1', 'Comp2026', '10');
	subscribeRound('s2', 'Comp2026', '10');
	await advance(POLL);
	expect(emitted).toEqual([{to: ['s1', 's2'], event: 'wca-live:round-update', data: {...round(), liveRoundId: '10'}}]);
});

it('a source that gives no answer does not empty the table', async () => {
	fetchRound.mockResolvedValue(round());
	subscribeRound('s1', 'Comp2026', '10');
	await advance(POLL);
	fetchRound.mockResolvedValue(null);
	await advance(POLL);
	expect(emitted).toHaveLength(1);
});

describe('one connection', () => {
	const connect = (userId: string | null) => {
		const listeners: Record<string, ((p?: any) => any)[]> = {};
		const client: any = {
			id: 's1',
			connected: true,
			data: {},
			on: (event: string, fn: any) => (listeners[event] = [...(listeners[event] || []), fn]),
		};
		let identified: () => void;
		listenForWcaLiveEvents(client, new Promise<void>((r) => (identified = r)));
		return {
			send: (event: string, payload?: any) => Promise.all((listeners[event] || []).map((fn) => fn(payload))),
			identify: () => {
				client.data.userId = userId;
				identified();
			},
			drop: () => {
				client.connected = false;
				(listeners.disconnect || []).forEach((fn) => fn());
			},
		};
	};
	const A = {competitionId: 'Comp2026', liveRoundId: '10'};
	const B = {competitionId: 'Comp2026', liveRoundId: '11'};
	const asked = () => fetchRound.mock.calls.map((c) => c[0]);
	beforeEach(() => fetchRound.mockResolvedValue(round()));

	it('a subscription sent before the user is known is kept', async () => {
		const c = connect('u1');
		c.send('wca-live:subscribe', A);
		await advance(150);
		c.identify();
		await advance(0);
		await advance(POLL);
		expect(asked()).toEqual(['10']);
	});

	it('a visitor who is not signed in gets no subscription', async () => {
		const c = connect(null);
		c.send('wca-live:subscribe', A);
		c.identify();
		await advance(POLL * 2);
		expect(asked()).toEqual([]);
	});

	it('leaving one round for another while waiting ends on the second one', async () => {
		const c = connect('u1');
		c.send('wca-live:subscribe', A);
		c.send('wca-live:unsubscribe', {liveRoundId: '10'});
		c.send('wca-live:subscribe', B);
		c.identify();
		await advance(0);
		await advance(POLL);
		expect(asked()).toEqual(['11']);
	});

	it('a connection that closes while waiting starts nothing', async () => {
		const c = connect('u1');
		c.send('wca-live:subscribe', A);
		c.drop();
		c.identify();
		await advance(POLL * 2);
		expect(asked()).toEqual([]);
	});

	it('a connection that closes later stops the polling', async () => {
		const c = connect('u1');
		c.identify();
		c.send('wca-live:subscribe', A);
		await advance(0);
		await advance(POLL);
		c.drop();
		await advance(POLL * 2);
		expect(asked()).toEqual(['10']);
	});

	it('an event without a payload does no harm', async () => {
		const c = connect('u1');
		c.identify();
		await expect(c.send('wca-live:subscribe')).resolves.toBeDefined();
		await expect(c.send('wca-live:unsubscribe')).resolves.toBeDefined();
	});
});
