import {ApolloLink, execute, gql} from '@apollo/client/core';
import {createGraphqlHttpLink} from '../graphql_http_link';

const QUERY = gql`query Me { me { id } }`;
const UPLOAD = gql`mutation Send($files: [Upload!], $note: String) { send(files: $files, note: $note) { id } }`;

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
const answer = (data: any) => new Response(JSON.stringify({data}), {headers: {'content-type': 'application/json'}});

function setup(fetch: any): ApolloLink {
	return createGraphqlHttpLink({uri: 'http://x.test/graphql', fetch, credentials: 'same-origin', headers: {'Apollo-Require-Preflight': 'true'}});
}

describe('createGraphqlHttpLink', () => {
	const unhandled: any[] = [];
	const onUnhandled = (e: any) => unhandled.push(e);
	beforeAll(() => process.on('unhandledRejection', onUnhandled));
	afterAll(() => process.off('unhandledRejection', onUnhandled));
	beforeEach(() => { unhandled.length = 0; });

	it('does not abort the signal of a request that finished', async () => {
		const fetch = jest.fn(async (..._args: any[]) => answer({me: {id: '1'}}));
		const result = await new Promise((resolve, reject) => execute(setup(fetch), {query: QUERY}).subscribe(resolve, reject));
		await tick();

		expect(result).toEqual({data: {me: {id: '1'}}});
		const init = fetch.mock.calls[0][1];
		expect(init.signal.aborted).toBe(false);
		expect(init.headers).toMatchObject({'content-type': 'application/json', 'apollo-require-preflight': 'true'});
	});

	it('still cancels a running request when nobody waits for it, without an unhandled error', async () => {
		let signal: AbortSignal;
		const fetch = jest.fn((_uri: string, init: RequestInit) => new Promise((_resolve, reject) => {
			signal = init.signal!;
			signal.addEventListener('abort', () => reject(signal.reason));
		}));
		const onError = jest.fn();
		const subscription = execute(setup(fetch), {query: QUERY}).subscribe({error: onError});
		await tick();
		subscription.unsubscribe();
		await tick();

		expect(signal!.aborted).toBe(true);
		expect(onError).not.toHaveBeenCalled();
		expect(unhandled).toEqual([]);
	});

	it('sends files as multipart, with no signal that could be aborted later', async () => {
		const fetch = jest.fn(async (..._args: any[]) => answer({send: {id: '1'}}));
		const variables = {files: [new File(['a'], 'a.png')], note: 'hi'};
		await new Promise((resolve, reject) => execute(setup(fetch), {query: UPLOAD, variables}).subscribe(resolve, reject));

		const init = fetch.mock.calls[0][1];
		expect(init.body).toBeInstanceOf(FormData);
		expect(JSON.parse(init.body.get('map'))).toEqual({1: ['variables.files.0']});
		expect(init.body.get('1').name).toBe('a.png');
		expect(init.signal).toBeUndefined();
		expect(init.headers).toMatchObject({'apollo-require-preflight': 'true'});
	});
});
