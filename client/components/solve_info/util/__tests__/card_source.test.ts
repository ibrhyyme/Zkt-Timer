// The solve card and the light device row: an older smart solve keeps its step summary on the
// device but not its moves, so the card asks the server for them (Basic members included),
// and says so plainly when it cannot reach it, instead of drawing an empty move list.

let mockMe: any = { id: 'u1', is_pro: true };
jest.mock('../../../../db/solves/init', () => ({ getSolveDb: () => null }));
jest.mock('../../../../util/event_handler', () => ({ emitEvent: jest.fn() }));
jest.mock('../../../../db/persist', () => ({ requestPersist: jest.fn() }));
jest.mock('../../../../util/offline-queue', () => ({ getAllQueued: jest.fn(async () => []) }));
jest.mock('../../../store', () => ({ getStore: () => ({ getState: () => ({ account: { me: mockMe } }) }) }));
let mockProEnabled = true;
jest.mock('../../../../lib/pro', () => ({
	isProEnabled: () => mockProEnabled,
	isPro: (u: any) => !!(u?.is_pro || u?.is_premium),
}));

import { cardSource, detailStateForDeviceRow } from '../card_source';

const lightSmart: any = {
	id: 's1',
	is_smart_cube: true,
	cube_type: 'wca',
	scramble_subset: '333',
	step_summary: '1|cfop|cross,852,0,5|oll,2428,1150,7',
};
const recentSmart: any = { ...lightSmart, smart_turns: 'R0 U120' };
const plain: any = { id: 'p1', is_smart_cube: false, cube_type: '333' };

beforeEach(() => {
	mockMe = { id: 'u1', is_pro: true };
	mockProEnabled = true;
});

describe('cardSource', () => {
	it('asks the server for the moves of a light row, Basic member or not', () => {
		expect(cardSource(false, lightSmart)).toBe('device-then-server');
	});

	it('stays on the device when the row has its moves, or is not a smart solve', () => {
		expect(cardSource(false, recentSmart)).toBe('device');
		expect(cardSource(false, plain)).toBe('device');
	});

	it('reads the server first for synced history and for a solve not on this device', () => {
		expect(cardSource(true, lightSmart)).toBe('server');
		expect(cardSource(false, null)).toBe('server');
	});

	it('asks for nothing a Basic member never had: no moves are recorded without Pro', () => {
		mockMe = { id: 'u1', is_pro: false };
		expect(cardSource(false, lightSmart)).toBe('device');
		mockProEnabled = false;
		expect(cardSource(false, lightSmart)).toBe('device-then-server');
	});

	it('leaves a 2x2 smart solve alone: it has no method breakdown to show', () => {
		expect(cardSource(false, { ...lightSmart, scramble_subset: '222' })).toBe('device');
	});
});

describe('detailStateForDeviceRow', () => {
	it('loading while the server is asked, the offline notice once it could not be reached', () => {
		expect(detailStateForDeviceRow(lightSmart, true)).toBe('loading');
		expect(detailStateForDeviceRow(lightSmart, false)).toBe('offline');
	});

	it('nothing to say for a row that has its moves', () => {
		expect(detailStateForDeviceRow(recentSmart, false)).toBeNull();
		expect(detailStateForDeviceRow(plain, false)).toBeNull();
		expect(detailStateForDeviceRow(null, true)).toBeNull();
	});
});
