import 'reflect-metadata';

// Account-merge rules of completeSocialSignIn, the completion and unlink resolvers,
// and the Apple code exchange, against an in-memory stand-in for Prisma.

process.env.JWT_SECRET = 'test-secret';

type Row = Record<string, any>;
const db: {users: Row[]; identities: Row[]} = {users: [], identities: []};
let siteConfig: Row = {social_login_enabled: true};

function matches(row: Row, where: Row): boolean {
	return Object.entries(where).every(([k, v]) => row[k] === v);
}

const prisma = {
	socialIdentity: {
		findUnique: jest.fn(async ({where}: any) => {
			const key = where.provider_subject;
			return db.identities.find((r) => r.provider === key.provider && r.subject === key.subject) || null;
		}),
		findFirst: jest.fn(async ({where}: any) => db.identities.find((r) => matches(r, where)) || null),
		findMany: jest.fn(async ({where}: any) => db.identities.filter((r) => matches(r, where))),
		create: jest.fn(async ({data}: any) => {
			const row = {id: `si-${db.identities.length + 1}`, created_at: new Date(), ...data};
			db.identities.push(row);
			return row;
		}),
		update: jest.fn(async ({where, data}: any) => {
			const row = db.identities.find((r) => r.id === where.id);
			Object.assign(row!, data);
			return row;
		}),
		deleteMany: jest.fn(async ({where}: any) => {
			const before = db.identities.length;
			db.identities = db.identities.filter((r) => !matches(r, where));
			return {count: before - db.identities.length};
		}),
	},
	userAccount: {
		update: jest.fn(async ({where, data}: any) => {
			const row = db.users.find((u) => u.id === where.id);
			Object.assign(row!, data);
			return row;
		}),
		findUnique: jest.fn(async ({where}: any) => {
			const u = db.users.find((x) => x.id === where.id);
			if (!u) return null;
			return {
				password: u.password,
				social_identities: db.identities.filter((r) => r.user_id === u.id),
				integrations: u.integrations || [],
			};
		}),
	},
};

const sendSocialLinkedEmail = jest.fn(async () => undefined);
const notifyAdminsOfNewUser = jest.fn(async () => undefined);
const logInfo = jest.fn();
const axiosPost = jest.fn();

jest.mock('../../database', () => ({getPrisma: () => prisma}));
jest.mock('../../models/site_config', () => ({getSiteConfig: async () => siteConfig}));
jest.mock('../../models/user_account', () => ({
	getUserByEmail: async (email: string) => db.users.find((u) => u.email === email.toLowerCase()) || null,
	getUserById: async (id: string) => db.users.find((u) => u.id === id) || null,
	getUserByUsername: async (name: string) => db.users.filter((u) => u.username.toLowerCase() === name.toLowerCase()),
	createUserAccount: async (first: string, last: string, email: string, username: string, password: string | null) => {
		const user = {id: `u-${db.users.length + 1}`, first_name: first, last_name: last, email, username, password, email_verified: false};
		db.users.push(user);
		return user;
	},
	getUserByIdWithProfile: jest.fn(),
	updateUserAccountWithParams: jest.fn(),
	sanitizeUser: (u: any) => ({...u}),
}));
jest.mock('../social_link_mail', () => ({sendSocialLinkedEmail: (...a: any[]) => (sendSocialLinkedEmail as any)(...a)}));
jest.mock('../admin_notification', () => ({notifyAdminsOfNewUser: (...a: any[]) => (notifyAdminsOfNewUser as any)(...a)}));
jest.mock('../rate_limit', () => ({checkRateLimit: jest.fn(async () => ({allowed: true, count: 1}))}));
jest.mock('../logger', () => ({logger: {warn: jest.fn(), info: (...a: any[]) => logInfo(...a), error: jest.fn()}}));
jest.mock('../redis', () => ({getRedisPubClient: jest.fn()}));
jest.mock('../../models/settings', () => ({createSetting: jest.fn(async () => undefined)}));
jest.mock('../../models/notification_preference', () => ({createNotificationPreference: jest.fn(async () => undefined)}));
jest.mock('../../models/session', () => ({createDefaultSession: jest.fn(async () => undefined)}));
jest.mock('../../models/profile', () => ({getOrCreateUserProfile: jest.fn()}));
jest.mock('../../models/ban_log', () => ({deactivateAllBanLogs: jest.fn()}));
jest.mock('axios', () => ({__esModule: true, default: {post: (...a: any[]) => axiosPost(...a)}}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const jwt = require('jsonwebtoken');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const jose = require('jose');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const social = require('../social_auth');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const {SocialAuthResolver} = require('../../resolvers/SocialAuth.resolver');

function ctx(opts: {isWebView?: boolean; cookies?: Row; user?: Row | null} = {}) {
	const res = {cookie: jest.fn(), clearCookie: jest.fn(), setHeader: jest.fn()};
	const req = {headers: {}, cookies: opts.cookies || {}, connection: {remoteAddress: '10.0.0.1'}, isWebView: !!opts.isWebView};
	return {req, res, user: opts.user ?? null} as any;
}

function identity(over: Row = {}) {
	return {
		provider: 'google',
		subject: 'g-sub',
		email: 'ayse@example.com',
		emailVerified: true,
		isPrivateRelay: false,
		firstName: 'Ayşe',
		lastName: 'Yılmaz',
		...over,
	};
}

function addUser(over: Row = {}): Row {
	const user: Row = {
		id: `u-${db.users.length + 1}`,
		email: 'ayse@example.com',
		username: 'ayse',
		password: 'hash',
		email_verified: true,
		admin: false,
		...over,
	};
	db.users.push(user);
	return user;
}

const sessionCookieSet = (c: any) => c.res.cookie.mock.calls.some((call: any[]) => call[0] === 'session');

beforeEach(() => {
	jest.clearAllMocks();
	db.users = [];
	db.identities = [];
	siteConfig = {social_login_enabled: true};
});

describe('completeSocialSignIn', () => {
	it('logs a known identity in', async () => {
		const user = addUser();
		db.identities.push({id: 'si-1', user_id: user.id, provider: 'google', subject: 'g-sub'});
		const c = ctx({isWebView: true});

		const result = await social.completeSocialSignIn(c.req, c.res, identity());

		expect(result).toMatchObject({success: true, needsUsername: false});
		expect(typeof result.sessionToken).toBe('string');
		expect(sessionCookieSet(c)).toBe(true);
		expect(sendSocialLinkedEmail).not.toHaveBeenCalled();
	});

	it('keeps the session token out of the body on web', async () => {
		const user = addUser();
		db.identities.push({id: 'si-1', user_id: user.id, provider: 'google', subject: 'g-sub'});
		const c = ctx();
		const result = await social.completeSocialSignIn(c.req, c.res, identity());
		expect(result.sessionToken).toBeNull();
		expect(sessionCookieSet(c)).toBe(true);
	});

	it('stores a fresh Apple refresh token on a known identity', async () => {
		const user = addUser();
		db.identities.push({id: 'si-1', user_id: user.id, provider: 'apple', subject: 'a-sub', apple_refresh_token: 'old'});
		const c = ctx();
		await social.completeSocialSignIn(c.req, c.res, identity({provider: 'apple', subject: 'a-sub'}), {
			appleRefreshToken: 'new',
			appleClientId: 'com.zktimer.app',
		});
		expect(db.identities[0]).toMatchObject({apple_refresh_token: 'new', apple_client_id: 'com.zktimer.app'});
	});

	it('links a verified email match to a verified account, mails, logs in, keeps the password', async () => {
		const user = addUser();
		const c = ctx();

		const result = await social.completeSocialSignIn(c.req, c.res, identity());

		expect(result).toMatchObject({success: true, needsUsername: false});
		expect(db.identities).toEqual([expect.objectContaining({user_id: user.id, provider: 'google', subject: 'g-sub'})]);
		expect(user.password).toBe('hash');
		expect(sendSocialLinkedEmail).toHaveBeenCalledWith(expect.objectContaining({id: user.id}), 'google');
		expect(sessionCookieSet(c)).toBe(true);
	});

	it('claims an unverified account: verifies it and clears the password', async () => {
		const user = addUser({email_verified: false, password: 'set-by-someone-else'});
		const c = ctx();

		const result = await social.completeSocialSignIn(c.req, c.res, identity());

		expect(result.success).toBe(true);
		expect(user.email_verified).toBe(true);
		expect(user.password).toBeNull();
		expect(user.tokens_valid_after).toBeInstanceOf(Date);
		expect(db.identities).toHaveLength(1);
		expect(sendSocialLinkedEmail).toHaveBeenCalled();
	});

	it('refuses an unverified provider email that matches an account, touching nothing', async () => {
		const user = addUser({email_verified: false});
		const c = ctx();

		await expect(social.completeSocialSignIn(c.req, c.res, identity({emailVerified: false}))).rejects.toMatchObject({
			socialCode: 'EMAIL_ALREADY_REGISTERED',
		});
		expect(user.password).toBe('hash');
		expect(user.email_verified).toBe(false);
		expect(db.identities).toHaveLength(0);
		expect(sessionCookieSet(c)).toBe(false);
	});

	it('refuses a second Google account on the same user and leaves the password', async () => {
		const user = addUser({email_verified: false});
		db.identities.push({id: 'si-1', user_id: user.id, provider: 'google', subject: 'other-google'});
		const c = ctx();

		await expect(social.completeSocialSignIn(c.req, c.res, identity())).rejects.toMatchObject({
			socialCode: 'PROVIDER_ALREADY_LINKED',
		});
		expect(user.password).toBe('hash');
		expect(user.email_verified).toBe(false);
	});

	it('parks a new user in a pending token with a suggested username', async () => {
		addUser({email: 'someone@else.com', username: 'AyseYilmaz'});
		const c = ctx({isWebView: true});

		const result = await social.completeSocialSignIn(c.req, c.res, identity());

		expect(result).toMatchObject({
			success: false,
			needsUsername: true,
			suggestedUsername: 'AyseYilmaz2',
			firstName: 'Ayşe',
			lastName: 'Yılmaz',
			email: 'ayse@example.com',
			isPrivateRelay: false,
		});
		const [name, token, opts] = c.res.cookie.mock.calls[0];
		expect(name).toBe('social_pending');
		expect(opts).toMatchObject({httpOnly: true, sameSite: 'none', secure: true});
		expect(result.pendingToken).toBe(token);
		expect(jwt.verify(token, 'test-secret')).toMatchObject({kind: 'social_pending', subject: 'g-sub'});
		expect(db.identities).toHaveLength(0);
	});

	it('does not put the pending token in the body on web', async () => {
		const c = ctx();
		const result = await social.completeSocialSignIn(c.req, c.res, identity());
		expect(result.pendingToken).toBeNull();
	});

	it('refuses a new account without an email', async () => {
		const c = ctx();
		await expect(social.completeSocialSignIn(c.req, c.res, identity({email: null}))).rejects.toMatchObject({
			socialCode: 'EMAIL_MISSING',
		});
	});

	it('refuses a new account whose email the provider did not verify, issuing no pending token', async () => {
		const c = ctx();
		await expect(social.completeSocialSignIn(c.req, c.res, identity({emailVerified: false}))).rejects.toMatchObject({
			socialCode: 'EMAIL_NOT_VERIFIED',
		});
		expect(c.res.cookie).not.toHaveBeenCalled();
	});

	describe('while social_login_enabled is off', () => {
		beforeEach(() => {
			siteConfig = {social_login_enabled: false};
		});

		it('refuses a member', async () => {
			const user = addUser();
			db.identities.push({id: 'si-1', user_id: user.id, provider: 'google', subject: 'g-sub'});
			const c = ctx();
			await expect(social.completeSocialSignIn(c.req, c.res, identity())).rejects.toMatchObject({
				socialCode: 'SOCIAL_LOGIN_DISABLED',
			});
			expect(sessionCookieSet(c)).toBe(false);
		});

		it('lets an admin in', async () => {
			const user = addUser({admin: true});
			db.identities.push({id: 'si-1', user_id: user.id, provider: 'google', subject: 'g-sub'});
			const c = ctx();
			await expect(social.completeSocialSignIn(c.req, c.res, identity())).resolves.toMatchObject({success: true});
		});

		it('opens no new signups', async () => {
			const c = ctx();
			await expect(social.completeSocialSignIn(c.req, c.res, identity())).rejects.toMatchObject({
				socialCode: 'SOCIAL_LOGIN_DISABLED',
			});
			expect(c.res.cookie).not.toHaveBeenCalled();
		});
	});

	describe('link mode (signed in)', () => {
		it('links, mails, and does not touch the session', async () => {
			const user = addUser({email: 'me@zkt.com'});
			const c = ctx({user});

			const result = await social.completeSocialSignIn(c.req, c.res, identity(), {loggedInUser: user});

			expect(result).toEqual({success: true, needsUsername: false});
			expect(db.identities).toEqual([expect.objectContaining({user_id: user.id, email: 'ayse@example.com'})]);
			expect(sendSocialLinkedEmail).toHaveBeenCalledWith(expect.objectContaining({id: user.id}), 'google');
			expect(sessionCookieSet(c)).toBe(false);
		});

		it('refuses an identity that belongs to another account', async () => {
			const owner = addUser({email: 'owner@zkt.com', username: 'owner'});
			const me = addUser({email: 'me@zkt.com', username: 'me'});
			db.identities.push({id: 'si-1', user_id: owner.id, provider: 'google', subject: 'g-sub'});
			const c = ctx({user: me});

			await expect(social.completeSocialSignIn(c.req, c.res, identity(), {loggedInUser: me})).rejects.toMatchObject({
				socialCode: 'IDENTITY_LINKED_ELSEWHERE',
			});
			expect(sessionCookieSet(c)).toBe(false);
		});

		it('is a no-op for an identity already on this account', async () => {
			const me = addUser();
			db.identities.push({id: 'si-1', user_id: me.id, provider: 'google', subject: 'g-sub'});
			const c = ctx({user: me});
			await expect(social.completeSocialSignIn(c.req, c.res, identity(), {loggedInUser: me})).resolves.toMatchObject({
				success: true,
			});
			expect(sendSocialLinkedEmail).not.toHaveBeenCalled();
			expect(db.identities).toHaveLength(1);
		});
	});
});

describe('usernames', () => {
	it('folds Turkish letters and strips the rest', () => {
		expect(social.usernameBase('Çağrı', 'Öztürk-Şen', null)).toBe('CagriOzturkSen');
	});

	it('caps at 18 characters', () => {
		expect(social.usernameBase('Bartholomew', 'Montgomery', null)).toHaveLength(18);
	});

	it('never builds a name from a relay address', () => {
		expect(social.usernameBase(null, null, 'k8x2@privaterelay.appleid.com')).toBe('cuber');
		expect(social.usernameBase(null, null, 'deniz.k@gmail.com')).toBe('denizk');
	});

	it('appends digits within the 18 limit when taken', async () => {
		addUser({username: 'Bartholomewmontgom'});
		const name = await social.suggestUsername('Bartholomew', 'Montgomery', null);
		expect(name).toBe('BartholomewMontgo2');
		expect(social.usernameError(name)).toBeNull();
	});
});

describe('completeSocialSignup', () => {
	const resolver = new SocialAuthResolver();

	async function pendingCtx(over: Row = {}) {
		const c = ctx();
		await social.completeSocialSignIn(c.req, c.res, identity(over));
		const token = c.res.cookie.mock.calls[0][1];
		return ctx({cookies: {social_pending: token}});
	}

	it('requires consent', async () => {
		const c = await pendingCtx();
		await expect(resolver.completeSocialSignup(c, 'ayse', false)).rejects.toThrow(/kabul/);
		expect(db.users).toHaveLength(0);
	});

	it('creates a verified passwordless account with the identity linked', async () => {
		const c = await pendingCtx();

		const user = await resolver.completeSocialSignup(c, 'ayse_y', true);

		expect(db.users).toHaveLength(1);
		expect(db.users[0]).toMatchObject({username: 'ayse_y', password: null, email_verified: true, first_name: 'Ayşe'});
		expect(db.identities).toEqual([expect.objectContaining({user_id: user.id, provider: 'google', subject: 'g-sub'})]);
		expect(logInfo).toHaveBeenCalledWith('[Signup] method=google', {userId: user.id});
		expect(notifyAdminsOfNewUser).toHaveBeenCalledWith(expect.anything(), 'google');
		expect(sendSocialLinkedEmail).not.toHaveBeenCalled();
		expect(c.res.clearCookie).toHaveBeenCalledWith('social_pending', expect.any(Object));
		expect(sessionCookieSet(c)).toBe(true);
	});

	it('refuses a pending token for an unverified email (issued before that rule)', async () => {
		const token = jwt.sign(
			{kind: 'social_pending', provider: 'google', subject: 'g-sub', email: 'ayse@example.com', emailVerified: false},
			'test-secret',
			{algorithm: 'HS256', expiresIn: 900}
		);
		const c = ctx({cookies: {social_pending: token}});
		await expect(resolver.completeSocialSignup(c, 'ayse_y', true)).rejects.toMatchObject({
			socialCode: 'EMAIL_NOT_VERIFIED',
		});
		expect(db.users).toHaveLength(0);
	});

	it('reads the pending token from the argument (iOS)', async () => {
		const first = ctx({isWebView: true});
		const result = await social.completeSocialSignIn(first.req, first.res, identity());
		const c = ctx({isWebView: true});
		const user = await resolver.completeSocialSignup(c, 'ayse_y', true, result.pendingToken);
		expect(typeof user.session_token).toBe('string');
	});

	it('refuses an expired or forged pending token', async () => {
		const forged = jwt.sign({kind: 'social_pending', subject: 'x'}, 'wrong-secret');
		await expect(resolver.completeSocialSignup(ctx({cookies: {social_pending: forged}}), 'ayse_y', true)).rejects.toThrow(
			/suresi/
		);
		// A WCA pending token is signed with the same secret but is not a social one.
		const wca = jwt.sign({email: 'a@b.c'}, 'test-secret');
		await expect(resolver.completeSocialSignup(ctx({cookies: {social_pending: wca}}), 'ayse_y', true)).rejects.toThrow(
			/suresi/
		);
	});

	it('refuses a taken or invalid username', async () => {
		const c = await pendingCtx();
		addUser({email: 'x@y.com', username: 'Taken'});
		await expect(resolver.completeSocialSignup(c, 'taken', true)).rejects.toThrow(/kullaniliyor/);
		await expect(resolver.completeSocialSignup(c, 'a b', true)).rejects.toThrow(/harf/);
	});

	it('refuses when the email got registered in between', async () => {
		const c = await pendingCtx();
		addUser({username: 'early'});
		await expect(resolver.completeSocialSignup(c, 'ayse_y', true)).rejects.toThrow(/kullanimda/);
	});
});

describe('unlinkSocialAccount', () => {
	const resolver = new SocialAuthResolver();

	it('refuses to remove the last way in', async () => {
		const user = addUser({password: null});
		db.identities.push({id: 'si-1', user_id: user.id, provider: 'google', subject: 'g-sub'});

		await expect(resolver.unlinkSocialAccount(ctx({user}), 'google')).rejects.toMatchObject({
			socialCode: 'LAST_SIGN_IN_METHOD',
		});
		expect(db.identities).toHaveLength(1);
	});

	it('removes it when a password exists, filtering by user id', async () => {
		const user = addUser();
		db.identities.push({id: 'si-1', user_id: user.id, provider: 'google', subject: 'g-sub'});

		await expect(resolver.unlinkSocialAccount(ctx({user}), 'google')).resolves.toBe(true);
		expect(db.identities).toHaveLength(0);
		expect(prisma.socialIdentity.deleteMany).toHaveBeenCalledWith({where: {id: 'si-1', user_id: user.id}});
	});

	it('counts another provider as a way in', async () => {
		const user = addUser({password: null});
		db.identities.push({id: 'si-1', user_id: user.id, provider: 'google', subject: 'g-sub'});
		db.identities.push({id: 'si-2', user_id: user.id, provider: 'apple', subject: 'a-sub'});
		await expect(resolver.unlinkSocialAccount(ctx({user}), 'google')).resolves.toBe(true);
	});

	it('counts a WCA login as a way in, but not a WCA link without identity', async () => {
		const user = addUser({password: null, integrations: [{service_name: 'wca', wca_user_id: null, wca_id: null}]});
		db.identities.push({id: 'si-1', user_id: user.id, provider: 'google', subject: 'g-sub'});
		await expect(resolver.unlinkSocialAccount(ctx({user}), 'google')).rejects.toMatchObject({
			socialCode: 'LAST_SIGN_IN_METHOD',
		});

		user.integrations = [{service_name: 'wca', wca_user_id: '123', wca_id: null}];
		await expect(resolver.unlinkSocialAccount(ctx({user}), 'google')).resolves.toBe(true);
	});

	it('revokes the Apple grant on unlink', async () => {
		process.env.APPLE_TEAM_ID = 'TEAM';
		process.env.APPLE_KEY_ID = 'KEY';
		const {privateKey} = await jose.generateKeyPair('ES256', {extractable: true});
		process.env.APPLE_PRIVATE_KEY = (await jose.exportPKCS8(privateKey)).replace(/\n/g, '\\n');
		axiosPost.mockResolvedValue({data: {}});

		const user = addUser();
		db.identities.push({
			id: 'si-1',
			user_id: user.id,
			provider: 'apple',
			subject: 'a-sub',
			apple_refresh_token: 'rt',
			apple_client_id: 'com.zktimer.app',
		});
		await resolver.unlinkSocialAccount(ctx({user}), 'apple');

		const [url, body] = axiosPost.mock.calls[0];
		expect(url).toBe('https://appleid.apple.com/auth/revoke');
		const form = new URLSearchParams(body);
		expect(form.get('token')).toBe('rt');
		expect(form.get('client_id')).toBe('com.zktimer.app');
		const secret = jose.decodeJwt(form.get('client_secret'));
		expect(secret).toMatchObject({iss: 'TEAM', sub: 'com.zktimer.app', aud: 'https://appleid.apple.com'});
		expect(jose.decodeProtectedHeader(form.get('client_secret'))).toMatchObject({alg: 'ES256', kid: 'KEY'});
	});

	it('rejects an unknown provider', async () => {
		const user = addUser();
		await expect(resolver.unlinkSocialAccount(ctx({user}), 'facebook')).rejects.toThrow(/saglayici/);
	});
});

describe('Apple code exchange', () => {
	beforeEach(async () => {
		process.env.APPLE_TEAM_ID = 'TEAM';
		process.env.APPLE_KEY_ID = 'KEY';
		const {privateKey} = await jose.generateKeyPair('ES256', {extractable: true});
		process.env.APPLE_PRIVATE_KEY = await jose.exportPKCS8(privateKey);
	});

	it('returns the ID token and refresh token', async () => {
		axiosPost.mockResolvedValue({data: {id_token: 'idt', refresh_token: 'rt'}});
		await expect(social.exchangeAppleCode('code', 'com.zktimer.web', 'https://zktimer.app/cb')).resolves.toEqual({
			idToken: 'idt',
			refreshToken: 'rt',
		});
		const form = new URLSearchParams(axiosPost.mock.calls[0][1]);
		expect(form.get('grant_type')).toBe('authorization_code');
		expect(form.get('redirect_uri')).toBe('https://zktimer.app/cb');
	});

	it('maps an Apple refusal to APPLE_EXCHANGE_FAILED', async () => {
		axiosPost.mockRejectedValue({response: {status: 400, data: {error: 'invalid_grant'}}});
		await expect(social.exchangeAppleCode('code', 'com.zktimer.app', null)).rejects.toMatchObject({
			socialCode: 'APPLE_EXCHANGE_FAILED',
		});
	});

	it('revoke never throws', async () => {
		axiosPost.mockRejectedValue(new Error('network'));
		await expect(social.revokeAppleToken('rt', 'com.zktimer.app')).resolves.toBe(false);
	});

	it('is off without the key', async () => {
		delete process.env.APPLE_PRIVATE_KEY;
		expect(social.appleConfigured()).toBe(false);
		await expect(social.exchangeAppleCode('code', 'com.zktimer.app', null)).rejects.toMatchObject({
			socialCode: 'PROVIDER_NOT_CONFIGURED',
		});
		await expect(social.revokeAppleToken('rt', 'com.zktimer.app')).resolves.toBe(false);
	});
});

describe('native sign-in needs a nonce', () => {
	const resolver = new SocialAuthResolver();

	it.each([null, undefined, ''])('socialSignIn refuses nonce %p before touching the token', async (nonce) => {
		await expect(resolver.socialSignIn(ctx(), 'google', 'any-token', nonce as any)).rejects.toMatchObject({
			socialCode: 'INVALID_TOKEN',
		});
	});

	it('linkSocialAccount refuses a missing nonce', async () => {
		const user = addUser();
		await expect(resolver.linkSocialAccount(ctx({user}), 'apple', 'any-token', null)).rejects.toMatchObject({
			socialCode: 'INVALID_TOKEN',
		});
		expect(db.identities).toHaveLength(0);
	});
});
