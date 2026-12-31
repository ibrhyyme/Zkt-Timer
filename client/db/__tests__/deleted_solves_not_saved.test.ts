// Every way to delete solves on this device takes them off the saved list as well. A deleted solve
// that stayed there kept its card on the profile, and the next choice was refused by the server.

const mockSolves: any[] = [];
const mockMatches = (s: any, where: any) =>
	typeof where === 'function'
		? where(s)
		: Object.entries<any>(where).every(([k, v]) => (v?.$in ? v.$in.includes(s[k]) : s[k] === v));
const mockSolveDb = {
	findOne: (where: any) => mockSolves.find((s) => mockMatches(s, where)) || null,
	find: (where: any) => mockSolves.filter((s) => mockMatches(s, where)),
	remove: (doc: any) => mockSolves.splice(mockSolves.indexOf(doc), 1),
	removeWhere: (where: any) => {
		for (const s of mockSolveDb.find(where)) mockSolveDb.remove(s);
	},
};
const mockForget = jest.fn();

jest.mock('../../lib/saved_solves/store', () => ({ forgetSolves: (ids: string[]) => mockForget(ids) }));
jest.mock('../solves/init', () => ({ getSolveDb: () => mockSolveDb, getSolveCacheDb: () => null }));
jest.mock('../sessions/init', () => ({ getSessionDb: () => ({ findOne: () => null, find: () => [], removeWhere: () => {} }) }));
jest.mock('../sessions/query', () => ({ fetchSessions: () => [], fetchSessionById: () => null }));
jest.mock('../solves/query', () => ({ fetchLastSolve: () => null, buildBucketFilter: () => ({}) }));
jest.mock('../settings/query', () => ({ getSetting: () => false }));
jest.mock('../persist', () => ({ requestPersist: jest.fn() }));
jest.mock('../lokijs', () => ({ stripLokiJsMetadata: (s: any) => ({ ...s }) }));
jest.mock('../solves/local-analysis', () => ({ localStepRowsForNewSolve: jest.fn() }));
jest.mock('../solves/apply-created', () => ({ applyCreatedSolve: jest.fn(), CREATED_SOLVE_SELECTION: '' }));
jest.mock('../solves/stats/solves/caching', () => ({ clearSolveStatCache: jest.fn(), clearSolveStatCacheForSession: jest.fn() }));
jest.mock('../solves/stats/solves/pb', () => ({ checkForPB: jest.fn() }));
jest.mock('../solves/stats/solves/worst', () => ({ checkForWorst: jest.fn() }));
jest.mock('../solves/stats/solves/cache/average_cache', () => ({ checkForCurrentAverageUpdate: jest.fn() }));
jest.mock('../../components/api', () => ({ gqlMutate: jest.fn(async () => ({})), gqlMutateTyped: jest.fn(async () => ({})) }));
jest.mock('../../components/store', () => ({ getStore: () => ({ dispatch: jest.fn() }) }));
jest.mock('../../actions/general', () => ({ openModal: jest.fn() }));
jest.mock('../../components/common/confirm_modal/ConfirmModal', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components/timer/helpers/params', () => ({ setTimerParams: jest.fn() }));
jest.mock('../../components/daily-goal/helpers/deleted-solves', () => ({ recordDeletedSolves: jest.fn() }));
jest.mock('../../lib/sync-gate', () => ({ canWriteSync: () => true }));
jest.mock('../../util/event_handler', () => ({ emitEvent: jest.fn() }));
jest.mock('../../util/toast', () => ({ toastInfo: jest.fn(), toastError: jest.fn(), toastWarning: jest.fn() }));
jest.mock('../../util/offline-queue', () => ({ addToQueue: jest.fn(), transformQueue: jest.fn(async () => {}) }));
jest.mock('../../util/offline-sync', () => ({ requestQueueFlush: jest.fn() }));
jest.mock('../../util/anon-mode', () => ({ syncAnonSolveCount: jest.fn() }));
jest.mock('../../util/solve-tombstones', () => ({ addSolveTombstones: jest.fn() }));
jest.mock('../../i18n/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));

import { deleteAllSolvesInSessionDb, deleteMultipleSolvesDb, deleteSolveDb } from '../solves/update';
import { bulkDeleteSessionsDb, deleteSessionDb } from '../sessions/update';

beforeEach(() => {
	mockForget.mockClear();
	mockSolves.length = 0;
	for (const [id, session_id] of [['a', 's1'], ['b', 's1'], ['c', 's2']]) mockSolves.push({ id, session_id, cube_type: '333' });
});

it.each<[string, () => Promise<unknown>, string[]]>([
	['one solve', () => deleteSolveDb({ id: 'a' } as any), ['a']],
	['selected solves', () => deleteMultipleSolvesDb([mockSolves[0], mockSolves[2]]), ['a', 'c']],
	['all solves of a session', () => deleteAllSolvesInSessionDb('s1', true), ['a', 'b']],
	['a session', () => deleteSessionDb({ id: 's1' } as any), ['a', 'b']],
	['several sessions', () => bulkDeleteSessionsDb(['s1', 's2']), ['a', 'b', 'c']],
])('deleting %s', async (_name, remove, gone) => {
	await remove();
	expect(mockForget.mock.calls).toEqual([[gone]]);
	expect(mockSolves.some((s) => gone.includes(s.id))).toBe(false);
});
