// Signing out must finish on the device whatever the server answers. A session the server no
// longer accepted (expired, revoked) used to make the logOut mutation fail, logOut() stopped
// there, and the user stayed "signed in" with their local data in place (found 2026-12-17).

const gqlMutate = jest.fn();
const clearOfflineData = jest.fn(async () => {});
const clearAccountCaches = jest.fn(async () => {});

jest.mock('@apollo/client', () => ({ gql: (s: any) => s }));
jest.mock('../../../components/api', () => ({ gqlMutate: (...a: any[]) => gqlMutate(...a) }));
jest.mock('../../../components/layout/offline', () => ({ clearOfflineData: () => clearOfflineData() }));
jest.mock('../cached-me', () => ({ clearCachedMe: jest.fn() }));
jest.mock('../session-token', () => ({ clearSessionToken: jest.fn(async () => {}) }));
jest.mock('../../solve-tombstones', () => ({ clearAllSolveTombstones: jest.fn() }));
jest.mock('../../offline-sync', () => ({ requestQueueFlush: jest.fn(async () => {}) }));
jest.mock('../clear-account-cache', () => ({ clearAccountCaches: () => clearAccountCaches() }));
jest.mock('../../../db/persist', () => ({ cancelPersist: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { logOut } = require('../logout');

function installBrowser() {
	const store = new Map<string, string>([
		['zkt_has_auth', '1'],
		['offlineHash', 'h'],
	]);
	(global as any).localStorage = {
		getItem: (k: string) => (store.has(k) ? store.get(k) : null),
		setItem: (k: string, v: string) => store.set(k, v),
		removeItem: (k: string) => store.delete(k),
	};
	(global as any).window = { location: { href: '/timer' } };
	return store;
}

describe('logOut', () => {
	beforeEach(() => jest.clearAllMocks());

	for (const [name, failure] of [
		['the server refuses the session', new Error('Cannot return null for non-nullable field Mutation.logOut.')],
		['there is no connection', new Error('Failed to fetch')],
	] as const) {
		it(`signs out on the device when ${name}`, async () => {
			const store = installBrowser();
			gqlMutate.mockRejectedValueOnce(failure);
			await logOut();
			expect(store.has('zkt_has_auth')).toBe(false);
			expect(store.has('offlineHash')).toBe(false);
			expect(clearAccountCaches).toHaveBeenCalled();
			expect(clearOfflineData).toHaveBeenCalled();
			expect((global as any).window.location.href).toBe('/welcome');
		});
	}
});
