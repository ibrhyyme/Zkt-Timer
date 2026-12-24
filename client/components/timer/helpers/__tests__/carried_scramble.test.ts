/**
 * "Open in timer" on /scramble hands the timer the scramble on screen. The opening timer asks
 * for a scramble twice (initTimer, then the layout's useScrambleForBucket), so the carried one
 * has to come with its bucket marked as served or the second request replaces it.
 */
const mockSettings: Record<string, any> = {};
let mockStore: Record<string, any> = {};

jest.mock('../../../../db/settings/query', () => ({ getSetting: (key: string) => mockSettings[key] }));
jest.mock('../../../../db/settings/update', () => ({
	setSetting: jest.fn((key: string, value: any) => {
		mockSettings[key] = value;
	}),
	setSettings: jest.fn((payload: Record<string, any>) => {
		Object.assign(mockSettings, payload);
		return Promise.resolve(true);
	}),
}));
jest.mock('../../../../db/sessions/active', () => ({ getActiveSessionId: () => 'main' }));
jest.mock('../../../../db/sessions/query', () => ({ fetchSessionById: () => ({ id: 'main' }), fetchSessions: () => [] }));
jest.mock('../../../../db/solves/init', () => ({ getSolveDb: () => null }));
jest.mock('../../../../db/solves/migrate_wca_subset', () => ({ migrateLokiSettingToWcaSubset: jest.fn() }));
// The session's solves are all 3x3: without the mark a first mount goes back to them.
jest.mock('../../../../db/solves/query', () => ({
	buildBucketFilter: (p: Record<string, any>) => p,
	fetchLastSolve: (filter: Record<string, any>) => (filter.scramble_subset === '333' ? { time: 12 } : null),
	fetchLastBucketForSession: () => ({ cube_type: 'wca', scramble_subset: '333' }),
}));
jest.mock('../../../../util/cubes/util', () => ({ getCubeTypeInfoById: (id: string) => ({ id }) }));
jest.mock('../params', () => ({
	setTimerParam: (key: string, value: any) => {
		mockStore[key] = value;
	},
	setTimerParams: (value: Record<string, any>) => Object.assign(mockStore, value),
}));
jest.mock('../scramble', () => ({
	commitScramble: (scramble: string) => Object.assign(mockStore, { scramble, originalScramble: scramble }),
	resetScramble: jest.fn(),
	generateTimerScramble: jest.fn(() => Promise.resolve('fresh')),
}));

import { setSettings } from '../../../../db/settings/update';
import { carryScrambleToTimer } from '../carried_scramble';
import { initTimer } from '../init';
import { resetScramble } from '../scramble';
import { lockedScrambleFor, storeLockedScramble } from '../scramble_lock';
import { markBucketSession } from '../session_bucket';

const openTimer = (props: Record<string, any> = {}) => initTimer(jest.fn(), props as any);

beforeEach(() => {
	jest.clearAllMocks();
	markBucketSession(null);
	mockStore = {};
	Object.assign(mockSettings, { session_id: 'main', cube_type: 'wca', scramble_subset: '333', locked_scramble: null, locked_scramble_bucket: null });
});

describe('carryScrambleToTimer', () => {
	it('opens the timer on that puzzle with that scramble, also in a session of another cube', async () => {
		carryScrambleToTimer('wca', '444', "R Uw2 F'");
		await openTimer();

		expect(setSettings).toHaveBeenCalledTimes(1);
		expect(mockSettings.scramble_subset).toBe('444');
		expect(mockStore).toMatchObject({ scramble: "R Uw2 F'", originalScramble: "R Uw2 F'", scrambleBucket: 'wca::444' });
		expect(resetScramble).not.toHaveBeenCalled();
	});

	it('is used once', async () => {
		carryScrambleToTimer('wca', '444', "R Uw2 F'");
		await openTimer();
		mockStore = {};
		await openTimer();

		expect(mockStore.scramble).toBeUndefined();
		expect(resetScramble).toHaveBeenCalledTimes(1);
	});

	it('leaves a scramble locked on the same puzzle alone', async () => {
		storeLockedScramble('R U', 'wca', '333');
		carryScrambleToTimer('wca', '333', 'F2 D');
		await openTimer();

		expect(mockStore.scramble).toBeUndefined();
		expect(resetScramble).not.toHaveBeenCalled();
	});

	it('is served over a scramble locked on another puzzle', async () => {
		storeLockedScramble('R U', 'wca', '333');
		carryScrambleToTimer('wca', '444', "R Uw2 F'");
		await openTimer();

		expect(mockStore.scramble).toBe("R Uw2 F'");
	});

	it('is dropped when the timer opens on another bucket', async () => {
		carryScrambleToTimer('wca', '444', "R Uw2 F'");
		mockSettings.scramble_subset = '555';
		await openTimer();
		mockSettings.scramble_subset = '444';
		await openTimer();

		expect(mockStore.scramble).toBeUndefined();
		expect(resetScramble).toHaveBeenCalledTimes(2);
	});
});

describe('a locked scramble', () => {
	it('is not replaced when the timer opens on its puzzle', async () => {
		storeLockedScramble('R U', 'wca', '333');
		await openTimer();

		expect(lockedScrambleFor('wca', '333')).toBe('R U');
		expect(resetScramble).not.toHaveBeenCalled();
	});

	it('stays off another puzzle, which gets its own scramble', async () => {
		storeLockedScramble('R U', 'wca', '333');
		markBucketSession('main');
		mockSettings.scramble_subset = '444';
		await openTimer();

		expect(lockedScrambleFor('wca', '444')).toBeNull();
		expect(resetScramble).toHaveBeenCalledTimes(1);
	});

	it('does not hold back a timer in a modal', async () => {
		storeLockedScramble('R U', 'wca', '333');
		await openTimer({ inModal: true });

		expect(resetScramble).toHaveBeenCalledTimes(1);
	});

	it('is cleared with its puzzle', () => {
		storeLockedScramble('R U', 'wca', '333');
		storeLockedScramble(null, 'wca', '333');

		expect(mockSettings).toMatchObject({ locked_scramble: null, locked_scramble_bucket: null });
	});
});

describe('the timer opened any other way', () => {
	it('asks for a scramble as before', async () => {
		await openTimer();

		expect(mockStore.scrambleBucket).toBeUndefined();
		expect(resetScramble).toHaveBeenCalledTimes(1);
	});
});
