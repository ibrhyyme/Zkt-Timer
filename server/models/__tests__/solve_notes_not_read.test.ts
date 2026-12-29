import 'reflect-metadata';

// A record, an average and a solve sent in a message are read by other people. The notes on those
// solves are their owner's, so they are not read from the database at all on these paths, except
// for a member's own profile, where the average card exports them ("add notes").

const calls: Record<string, any> = {};
const model = (name: string) => ({
	findMany: jest.fn(async (args: any) => ((calls[name] = args), [])),
	findUnique: jest.fn(async (args: any) => ((calls[name] = args), null)),
	update: jest.fn(async (args: any) => ((calls[name] = args), {})),
});
const prisma = {topSolve: model('topSolve'), topAverage: model('topAverage'), message: model('message')};

jest.mock('../../database', () => ({getPrisma: () => prisma}));
jest.mock('../../services/logger', () => ({logger: {warn: jest.fn(), info: jest.fn(), error: jest.fn()}}));
jest.mock('../user_account', () => ({
	getUserByUsername: jest.fn(async () => [{id: 'owner-1'}]),
	publicUserInclude: {select: {id: true}},
}));
jest.mock('../profile', () => ({getOrCreateUserProfile: jest.fn(async () => ({id: 'p-1', user_id: 'owner-1'}))}));

/* eslint-disable @typescript-eslint/no-var-requires */
const topSolve = require('../top_solve');
const messaging = require('../messaging');
const {queryActions} = require('../../api/profile');
/* eslint-enable @typescript-eslint/no-var-requires */

const WITHOUT_NOTES = {omit: {notes: true}};
const averageSolves = () => [1, 2, 3, 4, 5].map((n) => calls.topAverage.include[`solve_${n}`]);
const visit = (user: any) => queryActions.profile(null, {username: 'owner'}, {user});

it.each([
	['the leaderboard', () => topSolve.getTopSolves('333', 0)],
	['one record', () => topSolve.getTopSolve('r-1')],
	['a visitor on the profile', () => visit(null)],
	['another member on the profile', () => visit({id: 'someone'})],
])('single records: %s reads no notes', async (_name, read) => {
	await read();
	expect(calls.topSolve.include.solve).toEqual(WITHOUT_NOTES);
});

it.each([
	['the leaderboard', () => topSolve.getTopAverages('333', 0)],
	['one average', () => topSolve.getTopAverage('r-1')],
	['a visitor on the profile', () => visit(null)],
	['another member on the profile', () => visit({id: 'someone'})],
])('averages: %s reads no notes', async (_name, read) => {
	await read();
	expect(averageSolves()).toEqual(Array(5).fill(WITHOUT_NOTES));
});

it('a member reads their own notes on their own profile', async () => {
	await visit({id: 'owner-1'});
	expect(calls.topSolve.include.solve).toBe(true);
	expect(averageSolves()).toEqual(Array(5).fill(true));
});

it('a solve sent in a message comes without notes', async () => {
	await messaging.listMessages('c-1');
	expect(calls.message.include.solve).toEqual(WITHOUT_NOTES);
});
