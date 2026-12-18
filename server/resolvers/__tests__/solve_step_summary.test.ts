import 'reflect-metadata';

// Solve.step_summary is what the sync fragment carries to a device in place of the step rows.
// It has no column: it is worked out from the rows the sync reads load, so those reads must
// keep loading them, and a solve without rows answers null.

jest.mock('../../models/solve', () => ({
	createSolve: jest.fn(),
	bulkCreateSolves: jest.fn(),
	updateSolve: jest.fn(),
}));
jest.mock('../../models/solve_method_step', () => ({
	createSolveMethodSteps: jest.fn(),
	replaceSolveMethodSteps: jest.fn(),
}));
jest.mock('../../models/user_account', () => ({updateUserAccountWithParams: jest.fn()}));
jest.mock('../../services/logger', () => ({logger: {warn: jest.fn(), info: jest.fn(), error: jest.fn()}}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const {SolveResolver, SolveStepSummaryResolver} = require('../Solve.resolver');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const {decodeStepSummary} = require('../../../shared/util/solve/step_summary');

const ROWS = [
	{step_name: 'cross', method_name: 'roux', step_index: 0, total_time: 1.5, recognition_time: 0, turn_count: 7, skipped: false},
	{step_name: 'pll', method_name: 'roux', step_index: 1, total_time: 2.25, recognition_time: 0.5, turn_count: 11, skipped: false, case_set: 'pll', case_key: '333_pll_3'},
];

describe('Solve.step_summary', () => {
	it('is the summary of the loaded rows, method included', () => {
		const summary = new SolveStepSummaryResolver().step_summary({solve_method_steps: ROWS});
		const rows = decodeStepSummary(summary);
		expect(rows.map((r: any) => [r.step_name, r.method_name, r.total_time, r.turn_count, r.case_key])).toEqual([
			['cross', 'roux', 1.5, 7, null],
			['pll', 'roux', 2.25, 11, '333_pll_3'],
		]);
	});

	it('is null without rows (a read that did not load them, a solve with none)', () => {
		const r = new SolveStepSummaryResolver();
		expect(r.step_summary({})).toBeNull();
		expect(r.step_summary({solve_method_steps: []})).toBeNull();
	});

	it('the Pro sync reads load the rows it is made from', async () => {
		const findMany = jest.fn(async (_args: any): Promise<any[]> => []);
		const context = {user: {id: 'u', is_pro: true}, prisma: {solve: {findMany}}} as any;
		await new SolveResolver().solves(context, 100, 0);
		await new SolveResolver().solvesByIds(context, ['s-1']);
		await new SolveResolver().recoverMySolves(context, 100, 0);
		for (const call of findMany.mock.calls) expect(call[0].select.solve_method_steps).toBeTruthy();
	});
});
