import 'reflect-metadata';

// SavedSolve.resolver against an in-memory stand-in for its tables: who may save what, the newer
// press winning whatever order devices arrive in, and what a visitor of the profile can see.

import {fakeSavedSolveDb} from '../../__test__/fake_saved_solve_db';

jest.mock('../../services/logger', () => ({logger: {warn: jest.fn(), info: jest.fn(), error: jest.fn()}}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const {SavedSolveResolver, ProfileFavoriteSolvesResolver} = require('../SavedSolve.resolver');

const ME = 'user-me';
const OTHER = 'user-other';
const T = Date.parse('2026-12-01T10:00:00Z');
const at = (minutes: number) => new Date(T + minutes * 60_000);

let db: ReturnType<typeof fakeSavedSolveDb>;
const mine = new SavedSolveResolver();
const profile = new ProfileFavoriteSolvesResolver();
const ctx = (id = ME) => ({prisma: db.prisma, user: {id}}) as any;
const save = (id: string, minutes: number, saved = true) => ({solve_id: id, saved, set_at: at(minutes)});
// What the member's own list shows.
const list = async (id = ME) => (await mine.mySavedSolves(ctx(id))).filter((r) => r.saved).map((r) => r.solve_id);
const visit = (userId = ME) => profile.favorite_solves({user_id: userId}, {prisma: db.prisma, user: null});

function solve(id: string, user_id = ME) {
	db.solves.push({
		id,
		user_id,
		time: 9.62,
		raw_time: 9.62,
		cube_type: '333',
		scramble_subset: null,
		scramble: 'R U',
		dnf: false,
		plus_two: false,
		started_at: BigInt(T),
		is_smart_cube: true,
		is_virtual_cube: false,
		// What a visitor must never get from the profile.
		notes: 'SECRET-note',
		session_id: 'SECRET-session',
		smart_turns: 'SECRET-turns',
		smart_gyro: 'SECRET-gyro',
		smart_device_id: 'SECRET-device',
		device_id: 'SECRET-device-id',
		cube_id: 'SECRET-cube',
		share_code: 'SECRET-code',
	});
}

beforeEach(() => {
	db = fakeSavedSolveDb();
	['a', 'b', 'c', 'd'].forEach((id) => solve(id));
	solve('theirs', OTHER);
});

describe('saveSolves', () => {
	it('saves an own solve and lists it for its owner only', async () => {
		const result = await mine.saveSolves(ctx(), [save('a', 0)]);

		expect(result).toEqual({
			saved_solves: [{solve_id: 'a', saved: true, set_at: at(0), profile_place: null}],
			waiting: [],
			gone: [],
		});
		expect(await list()).toEqual(['a']);
		expect(await mine.mySavedSolves(ctx(OTHER))).toEqual([]);
	});

	it('writes nothing for a solve that is not the caller\'s', async () => {
		const result = await mine.saveSolves(ctx(), [save('theirs', 0)]);
		expect(result).toEqual({saved_solves: [], waiting: [], gone: ['theirs']});
		expect(db.rows()).toEqual([]);
	});

	it('cannot change the row of another member', async () => {
		await mine.saveSolves(ctx(OTHER), [save('theirs', 0)]);
		await mine.saveSolves(ctx(), [save('theirs', 5, false)]);
		expect(db.rows()).toMatchObject([{solve_id: 'theirs', user_id: OTHER, saved: true}]);
	});

	it('keeps the newer press whichever arrives last, and answers with it', async () => {
		await mine.saveSolves(ctx(), [save('a', 10, false)]);
		// The other device was offline: its older "save" arrives after the newer "remove".
		const late = await mine.saveSolves(ctx(), [save('a', 5, true)]);
		expect(late.saved_solves).toEqual([{solve_id: 'a', saved: false, set_at: at(10), profile_place: null}]);
		// The removal is told too: another device needs its time to save the solve again.
		expect(await mine.mySavedSolves(ctx())).toMatchObject([{solve_id: 'a', saved: false, set_at: at(10)}]);

		await mine.saveSolves(ctx(), [save('a', 20, true)]);
		expect(await list()).toEqual(['a']);
	});

	it('takes the newest of several presses for one solve in the same request', async () => {
		await mine.saveSolves(ctx(), [save('a', 3, false), save('a', 1, true), save('b', 1, true)]);
		expect(await list()).toEqual(['b']);
	});

	it('does not let a clock that runs ahead win for ever', async () => {
		const ahead = new Date(Date.now() + 365 * 24 * 3600_000);
		const result = await mine.saveSolves(ctx(), [{solve_id: 'a', saved: true, set_at: ahead}]);
		expect(result.saved_solves[0].set_at.getTime()).toBeLessThanOrEqual(Date.now());
	});

	it('says "waiting" for a solve not uploaded yet and "gone" for one deleted elsewhere', async () => {
		db.deleted.push({user_id: ME, kind: 'solve', record_id: 'was-deleted'});
		const result = await mine.saveSolves(ctx(), [save('not-yet', 0), save('was-deleted', 0), save('a', 0)]);
		expect(result.waiting).toEqual(['not-yet']);
		expect(result.gone).toEqual(['was-deleted']);
		expect(result.saved_solves.map((r: any) => r.solve_id)).toEqual(['a']);
	});

	it('refuses an empty list, a broken change and more than 200', async () => {
		await expect(mine.saveSolves(ctx(), [])).rejects.toThrow();
		await expect(mine.saveSolves(ctx(), [{solve_id: 'a', saved: true, set_at: new Date('nope')}])).rejects.toThrow();
		await expect(mine.saveSolves(ctx(), [{solve_id: 'a', set_at: at(0)}])).rejects.toThrow();
		await expect(mine.saveSolves(ctx(), Array.from({length: 201}, (_, i) => save(`s${i}`, 0)))).rejects.toThrow();
		expect(db.rows()).toEqual([]);
	});
});

describe('the profile', () => {
	beforeEach(() => mine.saveSolves(ctx(), ['a', 'b', 'c', 'd'].map((id, i) => save(id, i))));
	const shown = async () => (await visit()).map((s: any) => s.id);

	it('shows nothing until the member chooses', async () => {
		expect(await visit()).toEqual([]);
	});

	it('shows only the chosen solves, in the chosen order', async () => {
		await mine.setProfileSolves(ctx(), ['c', 'a']);
		expect(await shown()).toEqual(['c', 'a']);
		expect(await visit(OTHER)).toEqual([]);
	});

	it('swaps places without two solves ever holding the same one', async () => {
		await mine.setProfileSolves(ctx(), ['a', 'b', 'c']);
		await mine.setProfileSolves(ctx(), ['c', 'a', 'b']);
		expect(await shown()).toEqual(['c', 'a', 'b']);
		await mine.setProfileSolves(ctx(), ['b', 'd']);
		expect(await shown()).toEqual(['b', 'd']);
		await mine.setProfileSolves(ctx(), []);
		expect(await shown()).toEqual([]);
	});

	it('settles two devices choosing at the same moment', async () => {
		const transaction = db.prisma.$transaction;
		let first = true;
		db.prisma.$transaction = async (steps: any[]) => {
			if (first) {
				first = false;
				throw Object.assign(new Error('Unique constraint failed'), {code: 'P2002'});
			}
			return transaction(steps);
		};
		await mine.setProfileSolves(ctx(), ['b']);
		expect(await shown()).toEqual(['b']);
	});

	it('refuses a fourth, a repeated, an unsaved and someone else\'s solve, and changes nothing', async () => {
		await mine.setProfileSolves(ctx(), ['a']);
		await mine.saveSolves(ctx(), [save('d', 50, false)]);
		await mine.saveSolves(ctx(OTHER), [save('theirs', 0)]);

		await expect(mine.setProfileSolves(ctx(), ['a', 'b', 'c', 'd'])).rejects.toThrow();
		await expect(mine.setProfileSolves(ctx(), ['b', 'b'])).rejects.toThrow();
		await expect(mine.setProfileSolves(ctx(), ['b', 'd'])).rejects.toThrow();
		await expect(mine.setProfileSolves(ctx(), ['b', 'theirs'])).rejects.toThrow();
		expect(await shown()).toEqual(['a']);
	});

	it('loses a solve that is no longer saved, and does not get it back by saving it again', async () => {
		await mine.setProfileSolves(ctx(), ['a', 'b']);
		await mine.saveSolves(ctx(), [save('a', 60, false)]);
		expect(await shown()).toEqual(['b']);
		await mine.saveSolves(ctx(), [save('a', 61, true)]);
		expect(await shown()).toEqual(['b']);
	});

	it('gives a visitor the card and nothing private', async () => {
		await mine.setProfileSolves(ctx(), ['a']);
		const [shownSolve] = await visit();
		expect(shownSolve).toMatchObject({id: 'a', time: 9.62, cube_type: '333', scramble: 'R U', is_smart_cube: true});
		expect(JSON.stringify(shownSolve, (_k, v) => (typeof v === 'bigint' ? String(v) : v))).not.toMatch(/SECRET-/);
	});
});
