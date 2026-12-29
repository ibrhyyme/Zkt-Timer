import 'reflect-metadata';
import {getPrisma} from '../../database';
import {recordAdminAction} from '../../services/admin_audit';
import {AdminReportResolver} from '../AdminReport.resolver';

jest.mock('../../database');
jest.mock('../../services/admin_audit', () => ({recordAdminAction: jest.fn()}));

const updateMany = jest.fn();
const context = {user: {id: 'admin1'}} as any;

beforeEach(() => {
	jest.clearAllMocks();
	updateMany.mockResolvedValue({count: 1});
	(getPrisma as jest.Mock).mockReturnValue({userAccount: {updateMany}});
});

it('takes a member off the list and puts them back, each with an audit row', async () => {
	const resolver = new AdminReportResolver();
	await resolver.setRegularSolverHidden(context, 'u1', true);
	await resolver.setRegularSolverHidden(context, 'u1', false);
	expect(updateMany.mock.calls.map((c) => c[0])).toEqual([
		{where: {id: 'u1'}, data: {regular_solver_hidden_at: expect.any(Date)}},
		{where: {id: 'u1'}, data: {regular_solver_hidden_at: null}},
	]);
	expect((recordAdminAction as jest.Mock).mock.calls.map((c) => c[0].action)).toEqual([
		'regular_solver_hide',
		'regular_solver_show',
	]);
});

it('refuses an unknown member', async () => {
	updateMany.mockResolvedValue({count: 0});
	await expect(new AdminReportResolver().setRegularSolverHidden(context, 'yok', true)).rejects.toThrow('User not found');
	expect(recordAdminAction).not.toHaveBeenCalled();
});
