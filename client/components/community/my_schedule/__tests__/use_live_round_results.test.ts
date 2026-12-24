import * as React from 'react';
import {createRoot} from 'react-dom/client';

/** The live round on screen: always the selected round, always its newest result. */

const mockSocket = {
	connected: true,
	handlers: new Map<string, Set<(arg?: any) => void>>(),
	sent: [] as [string, any][],
	on(event: string, fn: any) {
		if (!this.handlers.has(event)) this.handlers.set(event, new Set());
		this.handlers.get(event)!.add(fn);
	},
	off(event: string, fn: any) {
		this.handlers.get(event)?.delete(fn);
	},
	emit(event: string, payload: any) {
		this.sent.push([event, payload]);
	},
	fire(event: string, arg?: any) {
		[...(this.handlers.get(event) || [])].forEach((fn) => fn(arg));
	},
};
const mockVisibility = new Set<(visible: boolean) => void>();
const mockQuery = jest.fn();

jest.mock('../../../api', () => ({gqlQueryTyped: (...args: any[]) => mockQuery(...args)}));
jest.mock('../../../../util/socket/socketio', () => ({socketClient: () => mockSocket}));
jest.mock('../../../../util/app-visibility', () => ({
	onVisibilityChange: (fn: any) => {
		mockVisibility.add(fn);
		return () => mockVisibility.delete(fn);
	},
}));

import {useLiveRoundResults} from '../useLiveResults';
import {clearCompetitionCaches, peekCached} from '../../competition-cache';

const COMP = 'zkt-test';
const g = global as any;
const saved = ['window', 'IS_REACT_ACT_ENVIRONMENT'].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const);

let hook: ReturnType<typeof useLiveRoundResults>;
let root: ReturnType<typeof createRoot>;
/** Requests in the order they went out; each test answers them when it wants. */
let requests: {roundId: string; answer: (data: any) => Promise<void>; fail: () => Promise<void>}[];

const act = (f: () => any): Promise<void> =>
	(React as any).act(async () => {
		await f();
	});

function element(): any {
	const doc: any = {nodeType: 9, nodeName: '#document', addEventListener() {}, removeEventListener() {}, activeElement: null, defaultView: {HTMLIFrameElement: class {}}};
	return {nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: doc, addEventListener() {}, removeEventListener() {}, textContent: '', firstChild: null, lastChild: null};
}

/** `best` tells one version of a round from another. */
const round = (code: string, best: number, extra: any = {}) => ({
	roundActivityCode: code,
	roundName: '',
	active: true,
	finished: false,
	numberOfAttempts: 5,
	sortBy: 'average',
	results: [{personName: 'A', best}],
	...extra,
});
const bestOnScreen = () => (hook.data as any)?.results?.[0]?.best ?? null;
const cachedBest = (roundId: string) => (peekCached<any>(`round:${COMP}:${roundId}`)?.data as any)?.results?.[0]?.best ?? null;

interface Shown {
	roundId: string;
	activityCode: string;
	active?: boolean;
	finished?: boolean;
}
const Host = ({roundId, activityCode, active = true, finished = false}: Shown) => {
	hook = useLiveRoundResults(COMP, roundId, true, {activityCode, active, finished});
	return null;
};
const show = (props: Shown) => act(() => root.render(React.createElement(Host, props)));

const R1: Shown = {roundId: 'one', activityCode: '333-r1'};
const R2: Shown = {roundId: 'two', activityCode: '333-r2'};

beforeEach(async () => {
	const set = (k: string, value: any) => Object.defineProperty(g, k, {value, configurable: true, writable: true});
	const kept: Record<string, string> = {};
	const localStorage = {
		getItem: (k: string) => kept[k] ?? null,
		setItem: (k: string, v: string) => (kept[k] = v),
		removeItem: (k: string) => delete kept[k],
		key: (i: number) => Object.keys(kept)[i] ?? null,
		get length() {
			return Object.keys(kept).length;
		},
	};
	set('window', {localStorage, addEventListener() {}, removeEventListener() {}});
	set('IS_REACT_ACT_ENVIRONMENT', true);
	mockSocket.connected = true;
	mockSocket.handlers.clear();
	mockSocket.sent = [];
	mockVisibility.clear();
	requests = [];
	mockQuery.mockReset();
	mockQuery.mockImplementation((_doc: any, vars: any) => {
		let resolve: any;
		let reject: any;
		const promise = new Promise((res, rej) => {
			resolve = res;
			reject = rej;
		});
		requests.push({
			roundId: vars.input.liveRoundId,
			answer: (data) => act(() => resolve({data: {wcaLiveRoundResults: data}})),
			fail: () => act(() => reject(new Error('offline'))),
		});
		return promise;
	});
	await clearCompetitionCaches();
	root = createRoot(element());
});
afterEach(async () => {
	await act(() => root.unmount());
	jest.useRealTimers();
	for (const [k, d] of saved) {
		if (d) Object.defineProperty(g, k, d);
		else delete g[k];
	}
});

it('subscribes again and asks for the newest result when the connection comes back', async () => {
	await show(R1);
	await requests[0].answer(round('333-r1', 1000));
	mockSocket.sent = [];

	mockSocket.connected = false;
	await act(() => mockSocket.fire('disconnect'));
	mockSocket.connected = true;
	await act(() => mockSocket.fire('connect'));

	expect(mockSocket.sent).toEqual([['wca-live:subscribe', {competitionId: COMP, liveRoundId: 'one'}]]);
	expect(requests).toHaveLength(2);
	await requests[1].answer(round('333-r1', 900));
	expect(bestOnScreen()).toBe(900);
});

it('subscribes once the socket connects when the page opens before it', async () => {
	mockSocket.connected = false;
	await show(R1);
	expect(mockSocket.sent).toEqual([]);
	mockSocket.connected = true;
	await act(() => mockSocket.fire('connect'));
	expect(mockSocket.sent).toEqual([['wca-live:subscribe', {competitionId: COMP, liveRoundId: 'one'}]]);
});

it('asks for the newest result as soon as the app is on screen again', async () => {
	await show(R1);
	await requests[0].answer(round('333-r1', 1000));
	await act(() => mockVisibility.forEach((fn) => fn(false)));
	expect(requests).toHaveLength(1);
	await act(() => mockVisibility.forEach((fn) => fn(true)));
	expect(requests).toHaveLength(2);
});

it('ignores a late update of the round that was just left', async () => {
	await show(R1);
	await requests[0].answer(round('333-r1', 1000));
	await show(R2);
	await requests[1].answer(round('333-r2', 2000));

	await act(() => mockSocket.fire('wca-live:round-update', round('333-r1', 950)));

	expect(bestOnScreen()).toBe(2000);
	expect(cachedBest('two')).toBe(2000);
});

it('tells two rounds with one number apart by the round id (day-split competitions)', async () => {
	await show(R1);
	await requests[0].answer(round('333-r1', 1000));
	await act(() => mockSocket.fire('wca-live:round-update', round('333-r1', 700, {liveRoundId: 'other-day'})));
	expect(bestOnScreen()).toBe(1000);
	await act(() => mockSocket.fire('wca-live:round-update', round('333-r1', 990, {liveRoundId: 'one'})));
	expect(bestOnScreen()).toBe(990);
});

it('takes an update that names the round by its live id (WCA)', async () => {
	await show({roundId: 'wcav1:Comp:333-r1', activityCode: '333-r1'});
	await requests[0].answer(round('wcav1:Comp:333-r1', 1000));
	await act(() => mockSocket.fire('wca-live:round-update', round('wcav1:Comp:333-r1', 950)));
	expect(bestOnScreen()).toBe(950);
});

it('does not let a slow older answer replace a newer update', async () => {
	await show(R1);
	await act(() => mockSocket.fire('wca-live:round-update', round('333-r1', 800)));
	await requests[0].answer(round('333-r1', 1000));
	expect(bestOnScreen()).toBe(800);
	expect(cachedBest('one')).toBe(800);
	expect(hook.loading).toBe(false);
});

it('never shows the previous round under the new one, not even for one frame', async () => {
	await show(R1);
	await requests[0].answer(round('333-r1', 1000));
	const seen: any[] = [];
	const Probe = (props: Shown) => {
		Host(props);
		seen.push([props.roundId, bestOnScreen()]);
		return null;
	};
	await act(() => root.render(React.createElement(Probe, R1)));
	await act(() => root.render(React.createElement(Probe, R2)));
	expect(seen.filter(([id, best]) => id === 'two' && best !== null)).toEqual([]);
});

it('asks again when the overview says the round has finished', async () => {
	await show(R1);
	await requests[0].answer(round('333-r1', 1000));
	await show({...R1, active: false, finished: true});
	expect(requests).toHaveLength(2);
	await requests[1].answer(round('333-r1', 900, {active: false, finished: true}));
	expect(hook.isFinished).toBe(true);
	expect(requests).toHaveLength(2);
});

it('polls a round the overview calls running even though its copy is from before the start', async () => {
	// The installed @types/jest predates this jest 28 option.
	jest.useFakeTimers({doNotFake: ['performance']} as any);
	await show(R1);
	await requests[0].answer(round('333-r1', 0, {active: false, results: []}));
	await act(() => jest.advanceTimersByTime(60 * 1000));
	expect(requests).toHaveLength(2);
});

// The overview runs up to two minutes behind; the round's own answer does not.
describe('the state of the round on screen', () => {
	const state = () => (hook.isFinished ? 'finished' : hook.isActive ? 'active' : 'idle');
	const push = (extra: any) => act(() => mockSocket.fire('wca-live:round-update', round('333-r1', 1000, extra)));

	it('is finished as soon as the round says so, and running again once it is reopened', async () => {
		await show(R1);
		await requests[0].answer(round('333-r1', 1000));
		await push({active: false, finished: true});
		expect(state()).toBe('finished');

		// The overview caught up with the end, then the desk opened the round again.
		await show({...R1, active: false, finished: true});
		await push({active: true, finished: false});
		expect(state()).toBe('active');
		// Every state came with the push: nothing had to be asked for again.
		expect(requests).toHaveLength(1);
	});

	it('follows the overview while only an older copy from the device is drawn', async () => {
		await show(R1);
		await requests[0].answer(round('333-r1', 1000, {active: false, finished: true}));
		await show(R2);
		// Back on a round whose kept copy says finished; it was reopened meanwhile.
		await show(R1);
		expect(bestOnScreen()).toBe(1000);
		expect(state()).toBe('active');
		await requests[2].answer(round('333-r1', 900));
		expect(state()).toBe('active');
	});

	it('does not ask twice because an old copy disagrees with the overview', async () => {
		await show(R1);
		await requests[0].answer(round('333-r1', 1000));
		await show(R2);
		await show(R1);
		expect(requests).toHaveLength(3);
		// The overview changes while the first answer is still on its way.
		await show({...R1, active: false, finished: true});
		expect(requests).toHaveLength(3);
		await requests[2].answer(round('333-r1', 900, {active: false, finished: true}));
		expect(bestOnScreen()).toBe(900);
		expect(state()).toBe('finished');
	});

	it('uses the overview before the round has answered at all', async () => {
		await show({...R1, active: false, finished: true});
		expect(state()).toBe('finished');
	});
});
