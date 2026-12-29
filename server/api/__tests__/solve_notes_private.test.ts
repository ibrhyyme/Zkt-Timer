import 'reflect-metadata';

// solve(id) and solveByShareCode answer anyone. The notes belong to the owner: they used to be in
// the answer for every visitor, though no card shows them.

const row = () => ({
	id: 'solve-1',
	user_id: 'owner-1',
	share_code: 'ABCDEFGH',
	notes: 'my note',
	solve_views: [{id: 'v1'}],
	user: {id: 'owner-1'},
});

jest.mock('../../database', () => ({getPrisma: () => ({solve: {findUnique: jest.fn(async () => row())}})}));
jest.mock('../../services/rate_limit', () => ({checkRateLimit: jest.fn(async () => ({allowed: true}))}));
jest.mock('../../services/logger', () => ({logger: {warn: jest.fn(), info: jest.fn(), error: jest.fn()}}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const {queryActions} = require('../solve');

const byId = (user: any) => queryActions.solve(null, {id: 'solve-1'}, {user});
const byCode = (user: any) => queryActions.solveByShareCode(null, {shareCode: 'ABCDEFGH'}, {user, req: null});

describe.each([
	['solve(id)', byId],
	['solveByShareCode', byCode],
])('%s', (_name, read) => {
	it.each([['a visitor', null], ['another member', {id: 'someone'}]])('gives %s no notes', async (_who, user) => {
		const solve = await read(user);
		expect(solve.id).toBe('solve-1');
		expect(solve.notes).toBeNull();
		expect(solve.solve_views).toEqual([]);
	});

	it('gives the owner their notes', async () => {
		const solve = await read({id: 'owner-1'});
		expect(solve.notes).toBe('my note');
		expect(solve.solve_views).toHaveLength(1);
	});
});
