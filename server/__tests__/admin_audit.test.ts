const create = jest.fn(async (_args: any) => ({}));
const findUnique = jest.fn();
const logError = jest.fn();

jest.mock('../database', () => ({
	getPrisma: () => ({adminAuditLog: {create}, userAccount: {findUnique}}),
}));
jest.mock('../services/logger', () => ({logger: {error: (...a: any[]) => logError(...a), info: jest.fn(), warn: jest.fn()}}));

/* eslint-disable @typescript-eslint/no-var-requires */
const {recordAdminAction, changedFields, auditLabelFor} = require('../services/admin_audit');
const {ADMIN_AUDIT_ACTIONS, isAdminAuditAction} = require('../../shared/admin_audit');
/* eslint-enable @typescript-eslint/no-var-requires */

beforeEach(() => jest.clearAllMocks());

describe('recordAdminAction', () => {
	it('names the target from its username and stores details as JSON', async () => {
		findUnique.mockResolvedValueOnce({id: 'u1', username: 'ali', email: 'a@x.test'});
		await recordAdminAction({actorId: 'admin', action: 'ban', targetUserId: 'u1', details: {minutes: 60}});
		expect(create).toHaveBeenCalledWith({
			data: {actor_id: 'admin', target_user_id: 'u1', target_label: 'ali', action: 'ban', details: '{"minutes":60}'},
		});
	});

	it('keeps a given label and does not look the member up', async () => {
		await recordAdminAction({actorId: 'admin', action: 'account_delete', targetLabel: 'gone_user', details: null});
		expect(findUnique).not.toHaveBeenCalled();
		expect((create.mock.calls[0] as any[])[0].data).toMatchObject({target_user_id: null, target_label: 'gone_user', details: null});
	});

	it('never throws when the write fails', async () => {
		create.mockRejectedValueOnce(new Error('db down'));
		await expect(recordAdminAction({actorId: 'admin', action: 'unban', targetLabel: 'x'})).resolves.toBeUndefined();
		expect(logError).toHaveBeenCalled();
	});
});

describe('helpers', () => {
	it('labels a member by username, then email, then id', () => {
		expect(auditLabelFor({username: 'ali', email: 'a@x', id: '1'})).toBe('ali');
		expect(auditLabelFor({username: null, email: 'a@x', id: '1'})).toBe('a@x');
		expect(auditLabelFor(null)).toBe('');
	});

	it('lists only the settings that really changed', () => {
		const before = {maintenance_mode: false, trainer_enabled: true, battle_enabled: true};
		expect(changedFields(before, {maintenance_mode: true, trainer_enabled: true, rooms_enabled: undefined})).toEqual({
			maintenance_mode: {from: false, to: true},
		});
	});

	it('knows every action and nothing else', () => {
		expect(ADMIN_AUDIT_ACTIONS).toContain('premium_grant');
		expect(isAdminAuditAction('ban')).toBe(true);
		expect(isAdminAuditAction('drop_table')).toBe(false);
		expect(new Set(ADMIN_AUDIT_ACTIONS).size).toBe(ADMIN_AUDIT_ACTIONS.length);
	});
});
