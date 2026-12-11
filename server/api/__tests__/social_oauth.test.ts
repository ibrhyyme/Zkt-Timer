// Web redirect flow for Google / Apple sign-in. The provider services are mocked: what is
// under test is the state cookie binding, the kill switch, the redirect targets and that
// no server text or foreign origin ever reaches a Location header.

process.env.JWT_SECRET = 'test-secret';
process.env.BASE_URI = 'https://zktimer.app';
process.env.GOOGLE_WEB_CLIENT_ID = 'google-web';
process.env.GOOGLE_CLIENT_SECRET = 'google-secret';
process.env.APPLE_SERVICES_ID = 'app.zktimer.web';

import jwt from 'jsonwebtoken';

const services = {
	appleConfigured: jest.fn(() => true),
	googleConfigured: jest.fn(() => true),
	isSocialLoginEnabled: jest.fn(async () => true),
	completeSocialSignIn: jest.fn(),
	exchangeAppleCode: jest.fn(),
	verifyAppleIdToken: jest.fn(),
	verifyGoogleIdToken: jest.fn(),
};
jest.mock('../../services/social_auth', () => services);

const getMe = jest.fn();
jest.mock('../../util/auth', () => ({getMe: (...a: any[]) => getMe(...a)}));

const getUserById = jest.fn();
jest.mock('../../models/user_account', () => ({getUserById: (...a: any[]) => getUserById(...a)}));

const checkRateLimit = jest.fn(async () => ({allowed: true, count: 1, ttl: 600}));
jest.mock('../../services/rate_limit', () => ({checkRateLimit: (...a: any[]) => (checkRateLimit as any)(...a)}));

jest.mock('../../util/request', () => ({extractIp: () => '1.2.3.4'}));
jest.mock('../../services/logger', () => ({logger: {warn: jest.fn(), error: jest.fn(), info: jest.fn()}}));

// In-memory stand-in for the native ticket store.
const redisStore = new Map<string, string>();
const redisSet = jest.fn(async (key: string, value: string) => {
	redisStore.set(key, value);
	return 'OK';
});
jest.mock('../../services/redis', () => ({
	getRedisPubClient: () => ({
		set: (...a: any[]) => (redisSet as any)(...a),
		multi: () => {
			const ops: any[] = [];
			const chain: any = {
				get: (k: string) => (ops.push(['get', k]), chain),
				del: (k: string) => (ops.push(['del', k]), chain),
				exec: async () =>
					ops.map(([op, k]) => {
						if (op === 'get') return [null, redisStore.get(k) ?? null];
						return [null, redisStore.delete(k) ? 1 : 0];
					}),
			};
			return chain;
		},
	}),
}));

const axiosPost = jest.fn();
jest.mock('axios', () => ({__esModule: true, default: {post: (...a: any[]) => axiosPost(...a)}}));

import {
	appleCallbackHandler,
	googleCallbackHandler,
	parseAppleUserName,
	sanitizeRedirectPath,
	socialRedeemHandler,
	socialStartHandler,
} from '../social_oauth';
import crypto from 'crypto';

function makeRes() {
	const res: any = {
		cookies: {} as Record<string, {value: string; opts: any}>,
		cleared: [] as string[],
		location: null as string | null,
		statusCode: 200,
		headersSent: false,
		cookie(name: string, value: string, opts: any) {
			res.cookies[name] = {value, opts};
		},
		clearCookie(name: string) {
			res.cleared.push(name);
		},
		headers: {} as Record<string, string>,
		body: null as any,
		setHeader(name: string, value: string) {
			res.headers[name] = value;
		},
		removeHeader(name: string) {
			delete res.headers[name];
			// Express keeps cookies in the Set-Cookie header.
			if (name === 'Set-Cookie') res.cookies = {};
		},
		type() {
			return res;
		},
		json(body: any) {
			res.body = body;
			res.headersSent = true;
		},
		redirect(status: number, url: string) {
			res.statusCode = status;
			res.location = url;
			res.headersSent = true;
		},
		status(code: number) {
			res.statusCode = code;
			return res;
		},
		send(body?: any) {
			res.body = body;
			res.headersSent = true;
		},
	};
	return res;
}

async function start(provider: string, query: any = {}) {
	const res = makeRes();
	await socialStartHandler({params: {provider}, query, cookies: {}, headers: {}} as any, res);
	return res;
}

/** Runs start, then hands the cookie it set to the callback, like the browser would. */
async function startedFlow(provider: 'google' | 'apple', query: any = {}) {
	const res = await start(provider, query);
	const cookie = res.cookies[`social_oauth_${provider}`].value;
	const state = new URL(res.location).searchParams.get('state');
	const payload: any = jwt.decode(cookie);
	return {cookie, state, payload, startRes: res};
}

const identity = {
	provider: 'google',
	subject: 'g-sub',
	email: 'a@b.com',
	emailVerified: true,
	isPrivateRelay: false,
	firstName: null,
	lastName: null,
};

beforeEach(() => {
	jest.clearAllMocks();
	redisStore.clear();
	services.isSocialLoginEnabled.mockResolvedValue(true);
	services.googleConfigured.mockReturnValue(true);
	services.appleConfigured.mockReturnValue(true);
	checkRateLimit.mockResolvedValue({allowed: true, count: 1, ttl: 600});
	getMe.mockResolvedValue(null);
	axiosPost.mockResolvedValue({data: {id_token: 'google-id-token'}});
	services.verifyGoogleIdToken.mockResolvedValue(identity);
	services.completeSocialSignIn.mockResolvedValue({success: true, needsUsername: false});
});

describe('sanitizeRedirectPath', () => {
	it.each([
		['/timer', '/timer'],
		['/stats?x=1', '/stats?x=1'],
		['//evil.com', null],
		['https://evil.com', null],
		['/\\evil.com', null],
		['timer', null],
		['/a\nb', null],
		[undefined, null],
	])('%p -> %p', (input, expected) => {
		expect(sanitizeRedirectPath(input)).toBe(expected);
	});
});

describe('parseAppleUserName', () => {
	it('reads the name Apple sends on the first authorization', () => {
		expect(parseAppleUserName('{"name":{"firstName":" Ada ","lastName":"Lovelace"}}')).toEqual({
			firstName: 'Ada',
			lastName: 'Lovelace',
		});
	});

	it('ignores junk', () => {
		expect(parseAppleUserName('not json')).toEqual({firstName: null, lastName: null});
		expect(parseAppleUserName(undefined)).toEqual({firstName: null, lastName: null});
	});
});

describe('start', () => {
	it('is a 404 for non-admins while the kill switch is off', async () => {
		services.isSocialLoginEnabled.mockResolvedValue(false);
		const res = await start('google');
		expect(res.statusCode).toBe(404);
		expect(res.location).toBeNull();
	});

	it('lets an admin through while the switch is off and signs that into the state', async () => {
		services.isSocialLoginEnabled.mockResolvedValue(false);
		getMe.mockResolvedValue({id: 'admin-1', admin: true});
		const {payload} = await startedFlow('google');
		expect(payload.a).toBe(true);
	});

	it('is a 404 for an unknown provider', async () => {
		const res = await start('facebook');
		expect(res.statusCode).toBe(404);
	});

	it('answers 429 when the IP is over the limit', async () => {
		checkRateLimit.mockResolvedValue({allowed: false, count: 31, ttl: 600});
		const res = await start('google');
		expect(res.statusCode).toBe(429);
	});

	it('sends Google the web client, PKCE and the raw nonce', async () => {
		const {startRes, payload, state} = await startedFlow('google', {redirect: '/stats'});
		const url = new URL(startRes.location);
		expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
		expect(url.searchParams.get('client_id')).toBe('google-web');
		expect(url.searchParams.get('redirect_uri')).toBe('https://zktimer.app/api/auth/google/callback');
		expect(url.searchParams.get('scope')).toBe('openid email profile');
		expect(url.searchParams.get('code_challenge_method')).toBe('S256');
		expect(url.searchParams.get('nonce')).toBe(payload.n);
		expect(state).toBe(payload.s);
		expect(payload.r).toBe('/stats');
		expect(startRes.cookies.social_oauth_google.opts).toMatchObject({httpOnly: true, sameSite: 'lax'});
	});

	it('asks Apple for a form_post and keeps its cookie cross-site capable', async () => {
		const {startRes, payload} = await startedFlow('apple');
		const url = new URL(startRes.location);
		expect(url.searchParams.get('response_mode')).toBe('form_post');
		expect(url.searchParams.get('scope')).toBe('name email');
		expect(url.searchParams.get('client_id')).toBe('app.zktimer.web');
		expect(url.searchParams.get('nonce')).toBe(payload.n);
		expect(startRes.cookies.social_oauth_apple.opts).toMatchObject({sameSite: 'none', secure: true, httpOnly: true});
	});

	it('drops a foreign redirect instead of carrying it', async () => {
		const {payload} = await startedFlow('google', {redirect: '//evil.com'});
		expect(payload.r).toBeNull();
	});

	it('sends a logged-out link attempt to the login page', async () => {
		const res = await start('google', {mode: 'link'});
		expect(res.location).toBe('/login?redirect=%2Faccount%2Flinked-accounts');
	});

	it('signs the user being linked into the state', async () => {
		getMe.mockResolvedValue({id: 'user-1', admin: false});
		const {payload} = await startedFlow('apple', {mode: 'link'});
		expect(payload).toMatchObject({m: 'link', u: 'user-1'});
	});

	it('reports a missing configuration with a code', async () => {
		services.googleConfigured.mockReturnValue(false);
		const res = await start('google');
		expect(res.location).toBe('/login?social_error=PROVIDER_NOT_CONFIGURED&provider=google');
	});
});

async function googleCallback(query: any, cookies: any = {}) {
	const res = makeRes();
	await googleCallbackHandler({query, cookies, params: {}, headers: {}} as any, res);
	return res;
}

describe('Google callback', () => {
	it('logs in and lands on the redirect carried in the state', async () => {
		const {cookie, state} = await startedFlow('google', {redirect: '/stats'});
		const res = await googleCallback({code: 'c', state}, {social_oauth_google: cookie});

		expect(axiosPost.mock.calls[0][1]).toContain('code_verifier=');
		expect(services.verifyGoogleIdToken).toHaveBeenCalledWith('google-id-token', expect.any(String));
		expect(services.completeSocialSignIn.mock.calls[0][3]).toEqual({
			loggedInUser: null,
			appleRefreshToken: null,
			appleClientId: null,
		});
		expect(res.location).toBe('/stats');
		expect(res.cleared).toContain('social_oauth_google');
	});

	it('defaults to /timer', async () => {
		const {cookie, state} = await startedFlow('google');
		const res = await googleCallback({code: 'c', state}, {social_oauth_google: cookie});
		expect(res.location).toBe('/timer');
	});

	it('refuses a state that does not match the cookie', async () => {
		const {cookie} = await startedFlow('google');
		const res = await googleCallback({code: 'c', state: 'forged'}, {social_oauth_google: cookie});
		expect(res.location).toBe('/login?social_error=state_mismatch&provider=google');
		expect(services.completeSocialSignIn).not.toHaveBeenCalled();
	});

	it('refuses when the cookie is missing', async () => {
		const res = await googleCallback({code: 'c', state: 'x'});
		expect(res.location).toBe('/login?social_error=state_mismatch&provider=google');
	});

	it('maps a cancel to access_denied', async () => {
		const {cookie, state} = await startedFlow('google');
		const res = await googleCallback({error: 'access_denied', state}, {social_oauth_google: cookie});
		expect(res.location).toBe('/login?social_error=access_denied&provider=google');
	});

	it('sends a new user to the completion screen with no personal data in the URL', async () => {
		services.completeSocialSignIn.mockResolvedValue({
			success: false,
			needsUsername: true,
			suggestedUsername: 'ada',
			email: 'a@b.com',
			firstName: 'Ada',
			isPrivateRelay: false,
		});
		const {cookie, state} = await startedFlow('google');
		const res = await googleCallback({code: 'c', state}, {social_oauth_google: cookie});
		expect(res.location).toBe('/social-signup?provider=google&username=ada');
	});

	it('carries the error code, never the server text', async () => {
		services.completeSocialSignIn.mockRejectedValue(
			Object.assign(new Error('Bu e-posta ile kayitli bir hesap var.'), {socialCode: 'EMAIL_ALREADY_REGISTERED'})
		);
		const {cookie, state} = await startedFlow('google');
		const res = await googleCallback({code: 'c', state}, {social_oauth_google: cookie});
		expect(res.location).toBe('/login?social_error=EMAIL_ALREADY_REGISTERED&provider=google');
	});

	it('is a 404 while the switch is off, unless the state says admin', async () => {
		const plain = await startedFlow('google');
		getMe.mockResolvedValue({id: 'admin-1', admin: true});
		const admin = await startedFlow('google');
		services.isSocialLoginEnabled.mockResolvedValue(false);

		const res1 = await googleCallback({code: 'c', state: plain.state}, {social_oauth_google: plain.cookie});
		expect(res1.statusCode).toBe(404);

		const res2 = await googleCallback({code: 'c', state: admin.state}, {social_oauth_google: admin.cookie});
		expect(res2.location).toBe('/timer');
	});
});

async function appleCallback(body: any, cookies: any = {}) {
	const res = makeRes();
	await appleCallbackHandler({body, cookies, query: {}, params: {}, headers: {'accept-language': 'tr-TR'}} as any, res);
	return res;
}

describe('Apple callback', () => {
	const appleIdentity = {...identity, provider: 'apple', subject: 'a-sub', firstName: null, lastName: null};

	beforeEach(() => {
		services.verifyAppleIdToken.mockResolvedValue(appleIdentity);
		services.exchangeAppleCode.mockResolvedValue({
			idToken: jwt.sign({sub: 'a-sub'}, 'x'),
			refreshToken: 'apple-rt',
		});
	});

	it('verifies the posted card with the raw nonce, keeps the refresh token and the first-time name', async () => {
		const {cookie, state, payload} = await startedFlow('apple');
		const res = await appleCallback(
			{code: 'c', id_token: 'posted', state, user: '{"name":{"firstName":"Ada","lastName":"L"}}'},
			{social_oauth_apple: cookie}
		);

		expect(services.verifyAppleIdToken).toHaveBeenCalledWith('posted', payload.n);
		expect(services.exchangeAppleCode).toHaveBeenCalledWith(
			'c',
			'app.zktimer.web',
			'https://zktimer.app/api/auth/apple/callback'
		);
		const [, , passedIdentity, opts] = services.completeSocialSignIn.mock.calls[0];
		expect(passedIdentity).toMatchObject({firstName: 'Ada', lastName: 'L'});
		expect(opts).toEqual({loggedInUser: null, appleRefreshToken: 'apple-rt', appleClientId: 'app.zktimer.web'});
		expect(res.location).toBe('/timer');
	});

	it('refuses a code whose card names another Apple user', async () => {
		services.exchangeAppleCode.mockResolvedValue({idToken: jwt.sign({sub: 'someone-else'}, 'x'), refreshToken: 'rt'});
		const {cookie, state} = await startedFlow('apple');
		const res = await appleCallback({code: 'c', id_token: 'posted', state}, {social_oauth_apple: cookie});
		expect(res.location).toBe('/login?social_error=INVALID_TOKEN&provider=apple');
		expect(services.completeSocialSignIn).not.toHaveBeenCalled();
	});

	it('links to the user signed into the state, even with no session cookie on the POST', async () => {
		getMe.mockResolvedValue({id: 'user-1', admin: false});
		const {cookie, state} = await startedFlow('apple', {mode: 'link'});
		getUserById.mockResolvedValue({id: 'user-1'});

		const res = await appleCallback({code: 'c', id_token: 'posted', state}, {social_oauth_apple: cookie});

		expect(getUserById).toHaveBeenCalledWith('user-1');
		expect(services.completeSocialSignIn.mock.calls[0][3].loggedInUser).toEqual({id: 'user-1'});
		expect(res.location).toBe('/account/linked-accounts?social_linked=apple');
	});

	it('sends link errors back to Linked Accounts', async () => {
		getMe.mockResolvedValue({id: 'user-1', admin: false});
		const {cookie, state} = await startedFlow('apple', {mode: 'link'});
		getUserById.mockResolvedValue({id: 'user-1'});
		services.completeSocialSignIn.mockRejectedValue(
			Object.assign(new Error('x'), {socialCode: 'IDENTITY_LINKED_ELSEWHERE'})
		);

		const res = await appleCallback({code: 'c', id_token: 'posted', state}, {social_oauth_apple: cookie});
		expect(res.location).toBe('/account/linked-accounts?social_error=IDENTITY_LINKED_ELSEWHERE&provider=apple');
	});

	it('marks a hidden-email signup with relay=1', async () => {
		services.completeSocialSignIn.mockResolvedValue({
			success: false,
			needsUsername: true,
			suggestedUsername: 'cuber',
			isPrivateRelay: true,
		});
		const {cookie, state} = await startedFlow('apple');
		const res = await appleCallback({code: 'c', id_token: 'posted', state}, {social_oauth_apple: cookie});
		expect(res.location).toBe('/social-signup?provider=apple&username=cuber&relay=1');
	});

	it('maps Apple cancel to access_denied', async () => {
		const {cookie, state} = await startedFlow('apple');
		const res = await appleCallback({error: 'user_cancelled_authorize', state}, {social_oauth_apple: cookie});
		expect(res.location).toBe('/login?social_error=access_denied&provider=apple');
	});
});

describe('native relay (Android Apple)', () => {
	const verifier = crypto.randomBytes(32).toString('hex');
	const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
	const appleIdentity = {...identity, provider: 'apple', subject: 'a-sub'};

	beforeEach(() => {
		services.verifyAppleIdToken.mockResolvedValue(appleIdentity);
		services.exchangeAppleCode.mockResolvedValue({idToken: jwt.sign({sub: 'a-sub'}, 'x'), refreshToken: 'rt'});
	});

	async function nativeCallback(result: any) {
		services.completeSocialSignIn.mockImplementation(async (req: any, res: any) => {
			// What startSession does: a cookie and the native header, both meant for the app.
			res.cookie('session', 'jwt', {});
			res.setHeader('X-Session-Token', 'jwt');
			return {...result, isWebViewSeen: req.isWebView};
		});
		const {cookie, state, payload} = await startedFlow('apple', {native: '1', challenge, mode: 'link'});
		const res = await appleCallback({code: 'c', id_token: 'posted', state}, {social_oauth_apple: cookie});
		return {res, payload};
	}

	function ticketFrom(res: any): string {
		const link = /window\.location\.href="([^"]+)"/.exec(res.body)[1];
		return new URL(link).searchParams.get('ticket') as string;
	}

	async function redeem(body: any) {
		const res = makeRes();
		await socialRedeemHandler({body, cookies: {}, headers: {}} as any, res);
		return res;
	}

	it('refuses a malformed challenge', async () => {
		const res = await start('apple', {native: '1', challenge: 'short'});
		expect(res.statusCode).toBe(400);
	});

	it('ignores mode=link and signs the challenge into the state', async () => {
		const {payload} = await nativeCallback({success: true, needsUsername: false, sessionToken: 'jwt'});
		expect(payload).toMatchObject({m: 'login', u: null, c: challenge});
	});

	it('answers with a relay page to the app, without the app\'s cookies', async () => {
		const {res} = await nativeCallback({success: true, needsUsername: false, sessionToken: 'jwt'});
		expect(res.statusCode).toBe(200);
		expect(res.body).toContain('zkttimer://oauth/social/apple?ticket=');
		expect(res.cookies.session).toBeUndefined();
		expect(res.headers['X-Session-Token']).toBeUndefined();
		expect(redisSet.mock.calls[0].slice(2)).toEqual(['EX', 120]);
	});

	it('redeems the ticket once with the right verifier', async () => {
		const {res} = await nativeCallback({success: true, needsUsername: false, sessionToken: 'jwt'});
		const ticket = ticketFrom(res);

		const first = await redeem({ticket, verifier});
		expect(first.body).toMatchObject({success: true, sessionToken: 'jwt', isWebViewSeen: true});
		expect(first.headers['X-Session-Token']).toBe('jwt');

		const second = await redeem({ticket, verifier});
		expect(second.statusCode).toBe(400);
	});

	it('burns the ticket on a wrong verifier', async () => {
		const {res} = await nativeCallback({success: false, needsUsername: true, pendingToken: 'p', suggestedUsername: 'ada'});
		const ticket = ticketFrom(res);

		const wrong = await redeem({ticket, verifier: crypto.randomBytes(32).toString('hex')});
		expect(wrong.statusCode).toBe(400);

		const right = await redeem({ticket, verifier});
		expect(right.statusCode).toBe(400);
	});

	it('hands errors back to the app as a code', async () => {
		services.completeSocialSignIn.mockRejectedValue(Object.assign(new Error('x'), {socialCode: 'EMAIL_MISSING'}));
		const {cookie, state} = await startedFlow('apple', {native: '1', challenge});
		const res = await appleCallback({code: 'c', id_token: 'posted', state}, {social_oauth_apple: cookie});
		expect(res.body).toContain('zkttimer://oauth/social/apple?error=EMAIL_MISSING');
	});

	it('rejects junk input to redeem', async () => {
		expect((await redeem({ticket: 'x', verifier})).statusCode).toBe(400);
		expect((await redeem({ticket: 'a'.repeat(43), verifier: 'short'})).statusCode).toBe(400);
	});
});
