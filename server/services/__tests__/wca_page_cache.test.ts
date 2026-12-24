// The competition page and list wait for WCA only when there is nothing to
// show yet, and an outage never replaces what we have.

export {};

jest.mock('axios');
jest.mock('../logger', () => ({logger: {info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()}}));
const mockStore = new Map<string, string>();
jest.mock('../redis', () => ({
	...jest.requireActual('../redis'),
	getValueFromRedis: async ({key}: any) => mockStore.get(key) ?? null,
	setKeyInRedis: async ({key}: any, v: string) => void mockStore.set(key, v),
}));

let now = Date.parse('2026-12-12T10:00:00Z');
let get: jest.Mock;
let page: typeof import('../wca_page_cache');
const fail = (status: number) => Object.assign(new Error(`status ${status}`), {response: {status}});

beforeEach(() => {
	jest.spyOn(Date, 'now').mockImplementation(() => now);
	jest.spyOn(console, 'error').mockImplementation(() => {});
	mockStore.clear();
	jest.resetModules();
	get = require('axios').get;
	page = require('../wca_page_cache');
});

it('a WCIF past its minute is served at once and renewed behind', async () => {
	get.mockResolvedValueOnce({data: {name: 'old'}});
	await page.readPageWcif('Comp2026');
	now += 90_000;
	let answer = (_: any) => {};
	get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
	expect((await page.readPageWcif('Comp2026')).name).toBe('old');
	answer({data: {name: 'new'}});
	await new Promise(setImmediate);
	expect((await page.readPageWcif('Comp2026')).name).toBe('new');
});

it('a competition WCA does not publish does not hold up the others', async () => {
	get.mockRejectedValueOnce(fail(404)).mockResolvedValueOnce({data: {name: 'x'}});
	expect(await page.readPageWcif('Hidden2026')).toBeNull();
	expect((await page.readPageWcif('Comp2026')).name).toBe('x');
});

it('a failure is not remembered as "no such competition"', async () => {
	get.mockRejectedValueOnce(fail(502)).mockResolvedValueOnce({data: {name: 'x'}});
	expect(await page.readPageWcif('Comp2026')).toBeNull();
	now += 5000;
	expect((await page.readPageWcif('Comp2026')).name).toBe('x');
});

it('the list survives an outage and an empty answer', async () => {
	get.mockResolvedValueOnce({data: [{id: 'A2026'}], headers: {}});
	await page.readUpcomingCompetitions();
	now += 9 * 60 * 60 * 1000;
	get.mockRejectedValueOnce(fail(503));
	expect(await page.readUpcomingCompetitions()).toHaveLength(1);
	now += 60_000;
	get.mockResolvedValueOnce({data: [], headers: {}});
	expect(await page.readUpcomingCompetitions()).toHaveLength(1);
});

it('without any list to show, a failure is an error and not an empty world', async () => {
	get.mockRejectedValueOnce(fail(503));
	await expect(page.readUpcomingCompetitions()).rejects.toThrow();
});
