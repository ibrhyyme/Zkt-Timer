/**
 * Ctrl+Backspace on the timer deletes every solve of the session, of every cube, for good. It asks
 * first whatever the settings say (İbrahim, 2026-12-31); the setting was off for almost everyone.
 */
let mockSolves: { id: string; session_id: string }[] = [];
let mockAsk = false;
const mockOpened: { body: any; options: any }[] = [];
const mockSend = jest.fn(async () => ({}));

jest.mock('../solves/init', () => ({
	getSolveCacheDb: () => null,
	getSolveDb: () => ({
		find: (where: any) => mockSolves.filter((s) => s.session_id === where.session_id),
		findOne: (where: any) => mockSolves.find((s) => s.session_id === where.session_id) ?? null,
		removeWhere: (where: any) => {
			mockSolves = mockSolves.filter((s) => s.session_id !== where.session_id);
		},
	}),
}));
jest.mock('../settings/query', () => ({ getSetting: (key: string) => key === 'confirm_delete_season' && mockAsk }));
jest.mock('../../components/store', () => ({ getStore: () => ({ dispatch: jest.fn() }) }));
jest.mock('../../actions/general', () => ({ openModal: (body: any, options: any) => mockOpened.push({ body, options }) }));
jest.mock('../../components/common/confirm_modal/ConfirmModal', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components/api', () => ({ gqlMutate: () => mockSend() }));
jest.mock('../../lib/sync-gate', () => ({ canWriteSync: () => true }));
jest.mock('../../i18n/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../../lib/saved_solves/store', () => ({ forgetSolves: jest.fn() }));
jest.mock('../../components/daily-goal/helpers/deleted-solves', () => ({ recordDeletedSolves: jest.fn() }));
jest.mock('../../components/timer/helpers/params', () => ({ setTimerParams: jest.fn() }));
jest.mock('../../util/event_handler', () => ({ emitEvent: jest.fn() }));
jest.mock('../../util/toast', () => ({ toastInfo: jest.fn() }));
jest.mock('../../util/offline-queue', () => ({ addToQueue: jest.fn() }));
jest.mock('../../util/offline-sync', () => ({ requestQueueFlush: jest.fn() }));
jest.mock('../../util/anon-mode', () => ({ syncAnonSolveCount: jest.fn() }));
jest.mock('../../util/solve-tombstones', () => ({ addSolveTombstones: jest.fn() }));
jest.mock('../persist', () => ({ requestPersist: jest.fn() }));
jest.mock('../lokijs', () => ({ stripLokiJsMetadata: (s: any) => s }));
jest.mock('../solves/query', () => ({ fetchLastSolve: () => null, buildBucketFilter: () => ({}) }));
jest.mock('../solves/local-analysis', () => ({ localStepRowsForNewSolve: jest.fn() }));
jest.mock('../solves/apply-created', () => ({ applyCreatedSolve: jest.fn(), CREATED_SOLVE_SELECTION: '' }));
jest.mock('../solves/stats/solves/caching', () => ({ clearSolveStatCache: jest.fn(), clearSolveStatCacheForSession: jest.fn() }));
jest.mock('../solves/stats/solves/pb', () => ({ checkForPB: jest.fn() }));
jest.mock('../solves/stats/solves/worst', () => ({ checkForWorst: jest.fn() }));
jest.mock('../solves/stats/solves/cache/average_cache', () => ({ checkForCurrentAverageUpdate: jest.fn() }));

import { deleteAllSolvesInSessionDb } from '../solves/update';

const left = () => mockSolves.map((s) => s.id);

beforeEach(() => {
	mockAsk = false;
	mockOpened.length = 0;
	mockSend.mockClear();
	mockSolves = [
		{ id: 'a', session_id: 's1' },
		{ id: 'b', session_id: 's1' },
		{ id: 'c', session_id: 's2' },
	];
});

it.each([false, true])('asks before it deletes anything, with the setting at %s', async (setting) => {
	mockAsk = setting;
	await deleteAllSolvesInSessionDb('s1');
	expect(mockOpened).toHaveLength(1);
	expect(mockOpened[0].options.description).toBe('common.clear_season_confirm');
	expect(left()).toEqual(['a', 'b', 'c']);
	expect(mockSend).not.toHaveBeenCalled();
});

it('deletes the session once it is confirmed, and only that one', async () => {
	await deleteAllSolvesInSessionDb('s1');
	await mockOpened[0].body.props.triggerAction();
	expect(left()).toEqual(['c']);
	expect(mockSend).toHaveBeenCalledTimes(1);
	expect(mockOpened).toHaveLength(1);
});

it.each([false, true])('does not ask about a session without solves, with the setting at %s', async (setting) => {
	mockAsk = setting;
	await deleteAllSolvesInSessionDb('empty');
	expect(mockOpened).toHaveLength(0);
	expect(mockSend).not.toHaveBeenCalled();
});
