import {IDBFactory} from 'fake-indexeddb';

/** The judge outbox on a real device store: a hung IndexedDB, and two tabs at once. */

const mockSend = jest.fn();
jest.mock('../judge-api', () => ({sendJudgeEntries: (...args: any[]) => mockSend(...args)}));
jest.mock('../platform', () => ({isNative: () => false}));
jest.mock('../auth/cached-me', () => ({getCachedMe: () => ({id: 'user-1'})}));
jest.mock('../../components/store', () => ({getStore: () => null}));

type Device = typeof import('../judge-outbox-device');

const g = global as any;
const entry = (id: string, attemptNo: number) => ({
	submissionId: id,
	cardId: 'card-1',
	kind: 'ATTEMPT' as const,
	attemptNo,
	value: 1234,
	rawValue: 1234,
	penalty: 0,
	permit: null,
	deviceSeq: attemptNo,
	userId: 'user-1',
	competitionId: 'zkt-test',
});

/** A tab: its own copy of the module over the same browser storage. */
function openTab(): Device {
	let tab!: Device;
	jest.isolateModules(() => {
		tab = require('../judge-outbox-device');
	});
	return tab;
}

const within = <T,>(ms: number, promise: Promise<T>) =>
	Promise.race([promise.then(() => 'done'), new Promise((resolve) => setTimeout(() => resolve('still waiting'), ms))]);

beforeEach(() => {
	const kept = new Map<string, string>();
	g.localStorage = {
		getItem: (k: string) => kept.get(k) ?? null,
		setItem: (k: string, v: string) => void kept.set(k, v),
		removeItem: (k: string) => void kept.delete(k),
	};
	g.indexedDB = new IDBFactory();
	mockSend.mockReset();
});

afterAll(() => {
	delete g.localStorage;
	delete g.indexedDB;
});

it('an IndexedDB that never answers does not hold a time back', async () => {
	// iOS after the WebView lost its connection to the database process.
	g.indexedDB = {open: () => ({})};
	mockSend.mockImplementation(async (items: any[]) => items.map((i) => ({submissionId: i.submissionId, status: 200, outcome: 'APPLIED'})));
	const {getJudgeOutbox} = openTab();
	expect(await within(4000, getJudgeOutbox().enqueue(entry('hung-000001', 1)))).toBe('done');
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(mockSend).toHaveBeenCalledTimes(1);
	expect(getJudgeOutbox().getSnapshot().items).toHaveLength(0);
}, 10000);

it('two tabs keep each other’s unsent times on the device', async () => {
	mockSend.mockRejectedValue('retry');
	const first = openTab();
	const second = openTab();
	await first.getJudgeOutbox().load();
	await second.getJudgeOutbox().load();
	await first.getJudgeOutbox().enqueue(entry('tab-one-0001', 1));
	await second.getJudgeOutbox().enqueue(entry('tab-two-0001', 2));

	const both = ['tab-one-0001', 'tab-two-0001'];
	const reopened = openTab();
	await reopened.getJudgeOutbox().load();
	expect(reopened.getJudgeOutbox().getSnapshot().items.map((i) => i.submissionId)).toEqual(both);

	// Each copy on its own is enough.
	g.localStorage.removeItem('zkt_judge_outbox_v1');
	const fromIdb = openTab();
	await fromIdb.getJudgeOutbox().load();
	expect(fromIdb.getJudgeOutbox().getSnapshot().items.map((i) => i.submissionId)).toEqual(both);
});

it('a delivered time leaves both copies, the other tab’s stays', async () => {
	mockSend.mockRejectedValue('retry');
	const first = openTab();
	const second = openTab();
	await first.getJudgeOutbox().enqueue(entry('tab-one-0001', 1));
	await second.getJudgeOutbox().load();
	await second.getJudgeOutbox().enqueue(entry('tab-two-0001', 2));
	mockSend.mockReset();
	mockSend.mockImplementation(async (items: any[]) => items.map((i) => ({submissionId: i.submissionId, status: 200, outcome: 'APPLIED'})));
	await first.getJudgeOutbox().flush(true);

	expect(JSON.parse(g.localStorage.getItem('zkt_judge_outbox_v1')).map((i: any) => i.submissionId)).toEqual(['tab-two-0001']);
	g.localStorage.removeItem('zkt_judge_outbox_v1');
	const reopened = openTab();
	await reopened.getJudgeOutbox().load();
	expect(reopened.getJudgeOutbox().getSnapshot().items.map((i) => i.submissionId)).toEqual(['tab-two-0001']);
});

it('a refused time is still named after the app is opened again, until it is dismissed', async () => {
	mockSend.mockImplementation(async (items: any[]) => items.map((i) => ({submissionId: i.submissionId, status: 200, outcome: 'LATE'})));
	const first = openTab().getJudgeOutbox();
	await first.enqueue({...entry('refused-0001', 2), competitorName: 'Ada', eventId: '333'});
	await first.flush(true);

	const second = openTab().getJudgeOutbox();
	await second.load();
	expect(second.getSnapshot().notices).toMatchObject([{submissionId: 'refused-0001', outcome: 'LATE', competitorName: 'Ada'}]);
	second.dismissNotice('refused-0001');

	const third = openTab().getJudgeOutbox();
	await third.load();
	expect(third.getSnapshot().notices).toEqual([]);
});
