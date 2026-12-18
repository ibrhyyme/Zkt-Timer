import {signupDigestBody, signupDigestWindows} from '../signup_digest';

const count = jest.fn();
const findMany = jest.fn();
const create = jest.fn();
const sendPushToUser = jest.fn();

jest.mock('../../database', () => ({
	getPrisma: () => ({userAccount: {count, findMany}, notification: {create}}),
}));
jest.mock('../redis', () => ({
	acquireRedisLock: jest.fn(),
	createRedisKey: jest.fn(),
	RedisNamespace: {},
}));
jest.mock('../push', () => ({sendPushToUser: (...a: any[]) => sendPushToUser(...a)}));
jest.mock('../logger', () => ({logger: {debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn()}}));
jest.mock('../ses', () => ({sendEmailWithTemplate: jest.fn()}));
jest.mock('../../models/notification_preference', () => ({getOrCreateNotificationPreferences: jest.fn()}));

import {runSignupDigest} from '../cron_signup_digest';

const iso = (w: {start: Date; end: Date}) => [w.start.toISOString(), w.end.toISOString()];

describe('signup digest', () => {
	beforeEach(() => jest.clearAllMocks());

	it('morning covers the whole of yesterday, Istanbul days', () => {
		const w = signupDigestWindows('morning', new Date('2026-12-18T07:00:00Z'));
		expect(iso(w.today)).toEqual(['2026-12-17T21:00:00.000Z', '2026-12-18T07:00:00.000Z']);
		expect(iso(w.yesterday)).toEqual(['2026-12-16T21:00:00.000Z', '2026-12-17T21:00:00.000Z']);
	});

	it('evening compares with yesterday up to the same hour', () => {
		const w = signupDigestWindows('evening', new Date('2026-12-18T17:00:00Z'));
		expect(iso(w.yesterday)).toEqual(['2026-12-16T21:00:00.000Z', '2026-12-17T17:00:00.000Z']);
	});

	it('words each slot', () => {
		expect(signupDigestBody('morning', 20, 94)).toBe('Dün toplam 94 kişi üye oldu. Bugün şu ana kadar 20.');
		expect(signupDigestBody('afternoon', 50, 0)).toBe('Bugün toplam 50 kişi üye oldu.');
		expect(signupDigestBody('evening', 70, 62)).toBe('Bugün toplam 70 kişi üye oldu. Dün bu saatte 62 kişiydi.');
	});

	it('counts verified members only and tells every admin once, in the app and by push', async () => {
		count.mockResolvedValueOnce(70).mockResolvedValueOnce(62);
		findMany.mockResolvedValue([{id: 'a1'}, {id: 'a2'}]);

		await runSignupDigest('evening', new Date('2026-12-18T17:00:00Z'));

		const body = 'Bugün toplam 70 kişi üye oldu. Dün bu saatte 62 kişiydi.';
		for (const [args] of count.mock.calls) expect(args.where.email_verified).toBe(true);
		expect(create).toHaveBeenCalledTimes(2);
		expect(create.mock.calls[0][0].data).toMatchObject({user_id: 'a1', in_app_message: body});
		expect(sendPushToUser.mock.calls).toEqual([
			['a1', 'Yeni üyeler', body, {link: '/admin/users'}],
			['a2', 'Yeni üyeler', body, {link: '/admin/users'}],
		]);
	});
});
