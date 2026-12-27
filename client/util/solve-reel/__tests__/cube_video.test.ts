const mockMake = jest.fn(async (..._: any[]) => 'video');
jest.mock('../make_reel', () => ({makeReelVideo: (...a: unknown[]) => mockMake(...a)}));
const mockQuery = jest.fn();
const mockGyro = jest.fn();
jest.mock('../../../components/api', () => ({gqlQuery: (...a: unknown[]) => mockQuery(...a), gqlQueryTyped: (...a: unknown[]) => mockGyro(...a)}));
jest.mock('../../../db/solves/query', () => ({fetchSolve: (id: string) => (id === 'penalised' ? {plus_two: true} : null)}));
jest.mock('../../../db/solves/stats/step_rows', () => ({solveStepRows: (s: any) => s.solve_method_steps || []}));
jest.mock('../../../components/timer/helpers/util', () => ({
	smartCubePuzzleFor: (type: string) => (type === '333' ? '333' : type === '222' ? '222' : null),
}));
jest.mock('../../../components/solve_info/solution_info/useLastLayerAlgs', () => ({loadLastLayerAlgs: async (): Promise<null> => null}));
jest.mock('../../../components/solve_info/util/solution_reading', () => ({
	solutionParts: () => ({}),
	readSolution: () => 'as held',
	readPlainSolution: () => 'plain',
}));
jest.mock('../../graphql/fragments', () => ({SOLVE_WITH_USER_FRAGMENT: 'fragment SolveWithUserFragment on Solve { id }'}));
jest.mock('../../storage', () => ({getStorageURL: (p: string) => p}));

import {makeCubeVideo, solveHasCubeVideo} from '../cube_video';
import {keepRecentMoves} from '../recent_moves';

const TURNS = "R@400 U@900 R'@1200";
const steps = [{step_name: 'cross'}];
const base: any = {id: 'old', cube_type: '333', scramble_subset: null, is_smart_cube: true, raw_time: 1.25, scramble: "R U' R'", dnf: false};
const run = (solve: any, pro: boolean) =>
	makeCubeVideo(solve, {me: {username: 'x'} as any, pro, onProgress: () => {}, signal: new AbortController().signal});
const made = () => ({solve: mockMake.mock.calls[0][0], opts: mockMake.mock.calls[0][1]});

beforeEach(() => {
	mockMake.mockClear();
	mockQuery.mockReset();
	mockGyro.mockReset();
});

describe('makeCubeVideo', () => {
	it('refuses a Basic solve whose moves are gone, even when the row still has them', async () => {
		await expect(run({...base, smart_turns: TURNS, solve_method_steps: steps}, false)).rejects.toMatchObject({reason: 'no_moves'});
		expect(mockQuery).not.toHaveBeenCalled();
	});

	it('makes a Basic solve of this visit from memory, without phases or a request', async () => {
		keepRecentMoves('fresh', TURNS, null);
		await run({...base, id: 'fresh'}, false);
		const {solve, opts} = made();
		expect(solve.moves).toHaveLength(3);
		expect(solve).toMatchObject({isPro: false, startAt: 0, timeMs: 1250, measuredMs: 1200, size: 3});
		expect(opts).toMatchObject({footage: null, gyro: [], reading: null});
		expect(mockQuery).not.toHaveBeenCalled();
		expect(mockGyro).not.toHaveBeenCalled();
	});

	it('takes an old Pro solve from the server, written plainly without a gyro', async () => {
		mockQuery.mockResolvedValue({data: {solve: {...base, smart_turns: TURNS, solve_method_steps: steps}}});
		await run(base, true);
		expect(made().opts.reading).toBe('plain');
		expect(mockGyro).not.toHaveBeenCalled();
	});

	it('takes the gyro of a solve that has one and reads it as it was held', async () => {
		mockGyro.mockResolvedValue({data: {solveReplayData: {smart_gyro: null}}});
		await run({...base, smart_turns: TURNS, solve_method_steps: steps, smart_rotations: '[]'}, true);
		expect(mockQuery).not.toHaveBeenCalled();
		expect(mockGyro).toHaveBeenCalledTimes(1);
		expect(made().opts.reading).toBe('as held');
	});

	it('tells a lost connection from a solve without moves', async () => {
		mockQuery.mockRejectedValue(new Error('network'));
		await expect(run(base, true)).rejects.toMatchObject({reason: 'offline'});
		mockQuery.mockResolvedValue({data: {solve: base}});
		await expect(run(base, true)).rejects.toMatchObject({reason: 'no_moves'});
	});

	it("reads the penalty off the device's row", async () => {
		await run({...base, id: 'penalised', smart_turns: TURNS, solve_method_steps: steps}, true);
		expect(made().solve.penalty()).toEqual({dnf: false, plusTwo: true});
	});
});

it('is offered for smart cube solves of the puzzles the cube can draw', () => {
	expect(solveHasCubeVideo(base)).toBe(true);
	expect(solveHasCubeVideo({...base, cube_type: '222'})).toBe(true);
	expect(solveHasCubeVideo({...base, cube_type: '444'})).toBe(false);
	expect(solveHasCubeVideo({...base, is_smart_cube: false})).toBe(false);
});
