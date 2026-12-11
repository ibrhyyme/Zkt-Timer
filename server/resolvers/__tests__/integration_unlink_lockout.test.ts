import 'reflect-metadata';
// Removing a WCA / ZKT link must not lock a passwordless member out, and must not refuse
// either when a Google or Apple sign-in still gets them in.

const getIntegration = jest.fn();
jest.mock('../../models/integration', () => ({getIntegration: (...a: any[]) => getIntegration(...a)}));

const revokeIntegration = jest.fn(async () => undefined);
jest.mock('../../integrations/oauth', () => ({
	getIntegrationGetMe: jest.fn(),
	linkOAuthAccount: jest.fn(),
	revokeIntegration: (...a: any[]) => (revokeIntegration as any)(...a),
}));

const isZktGrantWithdrawn = jest.fn(async () => true);
jest.mock('../../integrations/zkt_oauth', () => ({isZktGrantWithdrawn: (...a: any[]) => (isZktGrantWithdrawn as any)(...a)}));

import {IntegrationResolver} from '../Integration.resolver';

const wca = {id: 'int-wca', service_name: 'wca'};
const zkt = {id: 'int-zkt', service_name: 'zkt'};

function context(opts: {password?: string | null; integrations: any[]; socialCount: number}) {
	return {
		user: {id: 'user-1', password: opts.password ?? null},
		prisma: {
			integration: {
				findMany: jest.fn(async () => opts.integrations),
				delete: jest.fn(async ({where}: any) => ({id: where.id})),
			},
			socialIdentity: {count: jest.fn(async () => opts.socialCount)},
		},
	} as any;
}

const resolver = new IntegrationResolver();

beforeEach(() => {
	jest.clearAllMocks();
	getIntegration.mockResolvedValue(wca);
});

describe('deleteIntegration lockout guard', () => {
	it('refuses to remove the only way in', async () => {
		const c = context({integrations: [wca], socialCount: 0});
		await expect(resolver.deleteIntegration(c, 'wca')).rejects.toThrow(/tek giris yontemini/);
		expect(c.prisma.integration.delete).not.toHaveBeenCalled();
	});

	it('lets a passwordless member drop WCA while Google or Apple still signs them in', async () => {
		const c = context({integrations: [wca], socialCount: 1});
		await expect(resolver.deleteIntegration(c, 'wca')).resolves.toEqual({id: 'int-wca'});
		expect(c.prisma.socialIdentity.count).toHaveBeenCalledWith({where: {user_id: 'user-1'}});
	});

	it('still counts a password and another integration, without asking for social rows', async () => {
		const withPassword = context({password: 'hash', integrations: [wca], socialCount: 0});
		await expect(resolver.deleteIntegration(withPassword, 'wca')).resolves.toBeTruthy();

		const withZkt = context({integrations: [wca, zkt], socialCount: 0});
		await expect(resolver.deleteIntegration(withZkt, 'wca')).resolves.toBeTruthy();
		expect(withZkt.prisma.socialIdentity.count).not.toHaveBeenCalled();
	});
});

describe('withdrawn ZKT link (same rule)', () => {
	it('drops it when a social sign-in remains, keeps it when it is the only way in', async () => {
		getIntegration.mockResolvedValue(zkt);

		const kept = context({integrations: [zkt], socialCount: 0});
		await expect(resolver.integration(kept, 'zkt')).resolves.toBe(zkt);
		expect(kept.prisma.integration.delete).not.toHaveBeenCalled();

		const dropped = context({integrations: [zkt], socialCount: 1});
		await expect(resolver.integration(dropped, 'zkt')).resolves.toBeNull();
		expect(dropped.prisma.integration.delete).toHaveBeenCalledWith({where: {id: 'int-zkt'}});
	});
});
