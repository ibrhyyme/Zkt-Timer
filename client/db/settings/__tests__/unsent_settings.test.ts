/**
 * A setting changed while the server could not be reached (2026-12-16 crash panel: an
 * unhandled "status code 503" from /timer). The write was dropped, and the next launch put
 * the server's older value back over the user's choice.
 */

import Loki from 'lokijs';

let mockMe: any = {id: 'user-1'};
let mockCollection: Collection<any>;
let store: Record<string, string>;

jest.mock('../../../components/store', () => ({ getMe: () => mockMe }));
jest.mock('../init', () => ({ getSettingsDb: () => mockCollection }));
jest.mock('../../../components/api', () => ({
	gqlMutate: jest.fn(() => Promise.resolve({})),
	gqlQuery: jest.fn(() => Promise.resolve({data: {}})),
}));
jest.mock('../../../components/layout/offline', () => ({ updateOfflineHash: jest.fn() }));
jest.mock('../../../util/event_handler', () => ({ emitEvent: jest.fn() }));

import { gqlMutate, gqlQuery } from '../../../components/api';
import { refreshSettings, resendUnsentSettings, setSettings } from '../update';
import { getUnsentSettings } from '../unsent';

const mutate = gqlMutate as jest.Mock;
const sentInput = (call: number) => mutate.mock.calls[call][1].input;
// What the service worker answers while the device is offline.
const offline = () => Object.assign(new Error('Response not successful: Received status code 503'), {networkError: {statusCode: 503}});
const refused = () => Object.assign(new Error('bad'), {graphQLErrors: [{extensions: {code: 'BAD_INPUT'}}]});

beforeEach(() => {
	jest.clearAllMocks();
	mockMe = {id: 'user-1'};
	store = {};
	(global as any).localStorage = {
		getItem: (key: string) => (key in store ? store[key] : null),
		setItem: (key: string, value: string) => {
			store[key] = String(value);
		},
		removeItem: (key: string) => {
			delete store[key];
		},
	};
	mockCollection = new Loki('settings-unsent-test.db').addCollection('settings', {unique: ['id']});
	mockCollection.insert({id: 'cube_type', local: true, value: '333'});
	mockCollection.insert({id: 'session_id', local: true, value: 'a'});
});

afterEach(() => {
	delete (global as any).localStorage;
});

it('does not reject when the connection fails, and remembers the setting', async () => {
	mutate.mockRejectedValueOnce(offline());
	await expect(setSettings({cube_type: '222'})).resolves.toBe(false);
	expect(mockCollection.findOne({id: 'cube_type'}).value).toBe('222');
	expect(getUnsentSettings('user-1')).toEqual(['cube_type']);
	expect(getUnsentSettings('user-2')).toEqual([]);
});

it('sends it with the next write', async () => {
	mutate.mockRejectedValueOnce(offline());
	await setSettings({cube_type: '222'});
	await expect(setSettings({session_id: 'b'})).resolves.toBe(true);
	expect(sentInput(1)).toEqual(expect.objectContaining({cube_type: '222', session_id: 'b'}));
	expect(getUnsentSettings('user-1')).toEqual([]);
});

it('sends it at the next launch, and sends nothing when there is nothing left', async () => {
	mutate.mockRejectedValueOnce(offline());
	await setSettings({cube_type: '222'});
	await resendUnsentSettings('user-1');
	expect(sentInput(1)).toEqual({cube_type: '222'});
	await resendUnsentSettings('user-1');
	expect(mutate).toHaveBeenCalledTimes(2);
});

it('is not overwritten by a settings refresh before it was sent', async () => {
	mutate.mockRejectedValueOnce(offline());
	await setSettings({cube_type: '222'});
	(gqlQuery as jest.Mock).mockResolvedValueOnce({data: {settings: {cube_type: '333', session_id: 'c'}}});
	await refreshSettings();
	expect(mockCollection.findOne({id: 'cube_type'}).value).toBe('222');
	expect(mockCollection.findOne({id: 'session_id'}).value).toBe('c');
});

it('still rejects a refusal, and does not keep retrying it', async () => {
	mutate.mockRejectedValueOnce(refused());
	await expect(setSettings({cube_type: 'nope'})).rejects.toThrow('bad');
	expect(getUnsentSettings('user-1')).toEqual([]);
});
