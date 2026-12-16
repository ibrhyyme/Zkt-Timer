import {gql} from '@apollo/client';
import {ApolloLink, Observable, execute} from '@apollo/client/core';

type Breadcrumbs = typeof import('../breadcrumbs');

const listeners: Record<string, (event?: any) => void> = {};
let answer: () => Promise<any>;
let crumbs: Breadcrumbs;

function setPath(url: string) {
	const {pathname, href, host} = new URL(url, 'https://zktimer.app');
	Object.assign((global as any).window.location, {pathname, href, host});
}

/** The few browser parts the recorder touches; this project's Jest has no DOM. */
beforeEach(() => {
	const location = {origin: 'https://zktimer.app'};
	(global as any).window = {
		location,
		history: {
			pushState: (_s: unknown, _t: string, url: string) => setPath(url),
			replaceState: (_s: unknown, _t: string, url: string) => setPath(url),
		},
		fetch: () => answer(),
		addEventListener: (name: string, fn: () => void) => (listeners[name] = fn),
	};
	setPath('/timer');
	jest.resetModules();
	crumbs = require('../breadcrumbs');
	crumbs.watchSteps();
});

afterEach(() => {
	delete (global as any).window;
	jest.restoreAllMocks();
});

const texts = () => crumbs.stepsBeforeNow().map((s) => `${s.type} ${s.text}`);

/** A chain of fake elements, innermost first: [tag, class] each, with the sibling count of its parent. */
function element(chain: Array<[string, string]>, siblings = 1): any {
	const nodes = chain.map(([localName, cls]) => ({
		localName,
		textContent: 'Secret Name',
		children: [] as any[],
		parentElement: null as any,
		getAttribute: (name: string) => (name === 'class' ? cls : name === 'aria-label' ? 'Secret Name' : null),
	}));
	nodes.forEach((node, i) => {
		node.parentElement = nodes[i + 1] || null;
		if (nodes[i + 1]) nodes[i + 1].children = [...Array(siblings - 1).fill({}), node];
	});
	return {closest: () => nodes[0]};
}

describe('step buffer', () => {
	it('keeps the last 15 and counts a repeat instead of storing it again', () => {
		for (let i = 0; i < 40; i++) crumbs.addStep('page', `/p${i}`);
		crumbs.addStep('request', 'GET /api/x 500');
		crumbs.addStep('request', 'GET /api/x 500');
		const steps = crumbs.stepsBeforeNow();
		expect(steps).toHaveLength(crumbs.MAX_STEPS);
		expect(steps[0].text).toBe('/p26');
		expect(steps[14]).toMatchObject({text: 'GET /api/x 500', times: 2});
	});

	it('gives the time between each step and the error', () => {
		const clock = jest.spyOn(Date, 'now');
		crumbs.clearSteps();
		clock.mockReturnValue(10_000);
		crumbs.addStep('page', '/timer');
		clock.mockReturnValue(14_000);
		crumbs.addStep('network', 'offline');
		clock.mockReturnValue(14_500);
		expect(crumbs.stepsBeforeNow().map((s) => s.ms_before)).toEqual([4500, 500]);
	});
});

describe('pages', () => {
	it('notes the path without its query, once per page', () => {
		window.history.pushState(null, '', '/oauth/wca/login?code=secret');
		window.history.replaceState(null, '', '/oauth/wca/login');
		setPath('/solves?q=secret');
		listeners.popstate();
		expect(texts()).toEqual(['page /timer', 'page /oauth/wca/login', 'page /solves']);
	});
});

describe('pressed buttons', () => {
	it('names a button by class, never by its text or label', () => {
		expect(crumbs.describePress(element([['button', 'x zt-solve-info__delete']]))).toBe('button zt-solve-info__delete');
		expect(
			crumbs.describePress(
				element([['button', 'zt-button zt-button--primary'], ['div', 'zt-button__wrapper'], ['div', 'zt-sessions__actions flex']], 3)
			)
		).toBe('button in zt-sessions__actions 3/3');
		expect(crumbs.describePress(element([['a', 'text-sm']]))).toBe('a');
	});

	it('ignores a press on anything else and survives odd targets', () => {
		expect(crumbs.describePress({closest: (): null => null} as any)).toBeNull();
		expect(crumbs.describePress(null)).toBeNull();
		expect(() => listeners.click({target: {closest: () => ({})}})).not.toThrow();
	});
});

describe('failed requests', () => {
	it('notes status and path, not the query, and passes the answer through', async () => {
		const response = {status: 500};
		answer = () => Promise.resolve(response);
		await expect(window.fetch('/api/yt-thumb?q=secret')).resolves.toBe(response);
		await window.fetch('https://api.klipy.com/api/v1/SECRETKEY/gifs?q=secret', {method: 'post'});
		answer = () => Promise.resolve({status: 200});
		await window.fetch('/api/version');
		expect(texts().slice(1)).toEqual(['request GET /api/yt-thumb 500', 'request POST api.klipy.com 500']);
	});

	it('rethrows the same error and leaves out aborts, GraphQL and its own reports', async () => {
		const error = new TypeError('Failed to fetch');
		answer = () => Promise.reject(error);
		await expect(window.fetch('/api/version')).rejects.toBe(error);
		await window.fetch('/graphql').catch(() => {});
		await window.fetch('/api/client-crash').catch(() => {});
		answer = () => Promise.reject(Object.assign(new Error(), {name: 'AbortError'}));
		await window.fetch('/api/version').catch(() => {});
		expect(texts().slice(1)).toEqual(['request GET /api/version TypeError']);
	});

	it('names a GraphQL operation by its first field, without variables or server messages', async () => {
		const {createGraphqlStepLink} = require('../graphql_steps');
		const run = (result: () => Observable<any>) =>
			new Promise<void>((done) =>
				execute(ApolloLink.from([createGraphqlStepLink(), new ApolloLink(result)]), {
					query: gql`mutation Mutate($v: String) { setSetting(value: $v) { id } }`,
					variables: {v: 'secret'},
				}).subscribe({next: () => done(), error: () => done()})
			);
		const failed = (props: object) => () =>
			new Observable((o) => o.error(Object.assign(new Error('secret'), {name: 'ServerError', ...props})));

		await run(failed({statusCode: 503, result: {errors: [{message: 'Offline - API unavailable'}]}}));
		await run(failed({statusCode: 503, result: {}}));
		await run(failed({name: 'TypeError'}));
		await run(() => Observable.of({errors: [{message: 'secret', extensions: {code: 'BAD_INPUT'}}]}));
		await run(() => Observable.of({data: {setSetting: {id: '1'}}}));
		expect(texts().slice(1)).toEqual([
			'request mutation setSetting 503 offline',
			'request mutation setSetting 503',
			'request mutation setSetting TypeError',
			'request mutation setSetting BAD_INPUT',
		]);
	});
});
