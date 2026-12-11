// ID token verification against real jose, with locally generated keys standing in
// for Google's and Apple's JWKS endpoints.

let googleSet: any = null;
let appleSet: any = null;

jest.mock('jose', () => {
	const actual = jest.requireActual('jose');
	return {
		...actual,
		createRemoteJWKSet: (url: URL) => (...args: any[]) =>
			(url.host.includes('google') ? googleSet : appleSet)(...args),
	};
});
jest.mock('../../database', () => ({getPrisma: jest.fn()}));
jest.mock('../../models/site_config', () => ({getSiteConfig: jest.fn()}));
jest.mock('../../models/user_account', () => ({getUserByEmail: jest.fn(), getUserById: jest.fn(), getUserByUsername: jest.fn()}));
jest.mock('../../util/auth', () => ({}));
jest.mock('../social_link_mail', () => ({sendSocialLinkedEmail: jest.fn()}));
const redisKeys = new Set<string>();
jest.mock('../redis', () => ({
	getRedisPubClient: () => ({
		set: async (key: string, _v: string, _ex: string, _ttl: number, _nx: string) => {
			if (redisKeys.has(key)) return null;
			redisKeys.add(key);
			return 'OK';
		},
	}),
}));
jest.mock('../logger', () => ({logger: {warn: jest.fn(), info: jest.fn(), error: jest.fn()}}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const jose = jest.requireActual('jose');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const social = require('../social_auth');

let googleKey: any;
let appleKey: any;
let strangerKey: any;

beforeAll(async () => {
	const g = await jose.generateKeyPair('RS256');
	const a = await jose.generateKeyPair('RS256');
	const s = await jose.generateKeyPair('RS256');
	googleKey = g.privateKey;
	appleKey = a.privateKey;
	strangerKey = s.privateKey;
	const gJwk = {...(await jose.exportJWK(g.publicKey)), kid: 'g1', alg: 'RS256'};
	const aJwk = {...(await jose.exportJWK(a.publicKey)), kid: 'a1', alg: 'RS256'};
	googleSet = jose.createLocalJWKSet({keys: [gJwk]});
	appleSet = jose.createLocalJWKSet({keys: [aJwk]});
});

beforeEach(() => {
	process.env.GOOGLE_WEB_CLIENT_ID = 'web-client.apps.googleusercontent.com';
	process.env.GOOGLE_IOS_CLIENT_ID = 'ios-client.apps.googleusercontent.com';
	process.env.APPLE_BUNDLE_ID = 'com.zktimer.app';
	process.env.APPLE_SERVICES_ID = 'com.zktimer.web';
});

async function sign(
	key: any,
	kid: string,
	claims: Record<string, any>,
	opts: {iss: string; aud: string; exp?: number | string}
): Promise<string> {
	return new jose.SignJWT(claims)
		.setProtectedHeader({alg: 'RS256', kid})
		.setIssuer(opts.iss)
		.setAudience(opts.aud)
		.setSubject(claims.sub ?? 'sub-1')
		.setIssuedAt()
		.setExpirationTime(opts.exp ?? '10m')
		.sign(key);
}

const googleToken = (claims: Record<string, any> = {}, opts: Partial<{iss: string; aud: string; exp: number}> = {}) =>
	sign(
		googleKey,
		'g1',
		{sub: 'g-sub', email: 'Ayse@Gmail.com', email_verified: true, given_name: 'Ayşe', family_name: 'Yılmaz', ...claims},
		{iss: 'https://accounts.google.com', aud: 'web-client.apps.googleusercontent.com', ...opts}
	);

const appleToken = (claims: Record<string, any> = {}, opts: Partial<{iss: string; aud: string; exp: number}> = {}) =>
	sign(
		appleKey,
		'a1',
		{sub: 'a-sub', email: 'x7@privaterelay.appleid.com', email_verified: 'true', is_private_email: 'true', ...claims},
		{iss: 'https://appleid.apple.com', aud: 'com.zktimer.app', ...opts}
	);

async function expectInvalid(p: Promise<any>, code = 'INVALID_TOKEN') {
	await expect(p).rejects.toMatchObject({socialCode: code});
}

describe('verifyGoogleIdToken', () => {
	it('accepts a valid token and maps the identity', async () => {
		const identity = await social.verifyGoogleIdToken(await googleToken(), null);
		expect(identity).toEqual({
			provider: 'google',
			subject: 'g-sub',
			email: 'ayse@gmail.com',
			emailVerified: true,
			isPrivateRelay: false,
			firstName: 'Ayşe',
			lastName: 'Yılmaz',
		});
	});

	it('accepts the iOS client id and the bare issuer', async () => {
		const token = await googleToken({}, {aud: 'ios-client.apps.googleusercontent.com', iss: 'accounts.google.com'});
		await expect(social.verifyGoogleIdToken(token, null)).resolves.toMatchObject({subject: 'g-sub'});
	});

	it('rejects a token for another app (wrong aud)', async () => {
		await expectInvalid(social.verifyGoogleIdToken(await googleToken({}, {aud: 'someone-else'}), null));
	});

	it('rejects a wrong issuer', async () => {
		await expectInvalid(social.verifyGoogleIdToken(await googleToken({}, {iss: 'https://evil.example'}), null));
	});

	it('rejects an expired token', async () => {
		const past = Math.floor(Date.now() / 1000) - 3600;
		await expectInvalid(social.verifyGoogleIdToken(await googleToken({}, {exp: past}), null));
	});

	it('rejects a token signed by a key Google does not publish', async () => {
		const forged = await sign(strangerKey, 'g1', {sub: 'g-sub'}, {iss: 'https://accounts.google.com', aud: 'web-client.apps.googleusercontent.com'});
		await expectInvalid(social.verifyGoogleIdToken(forged, null));
	});

	it('rejects garbage', async () => {
		await expectInvalid(social.verifyGoogleIdToken('not-a-jwt', null));
	});

	it('checks the nonce when one is given', async () => {
		const token = await googleToken({nonce: 'n-123'});
		await expect(social.verifyGoogleIdToken(token, 'n-123')).resolves.toMatchObject({subject: 'g-sub'});
		await expectInvalid(social.verifyGoogleIdToken(token, 'other'));
	});

	it('accepts a token once', async () => {
		const token = await googleToken({jti: 'once'});
		await expect(social.verifyGoogleIdToken(token, null)).resolves.toBeTruthy();
		await expectInvalid(social.verifyGoogleIdToken(token, null));
	});

	it('reports an unverified Google email as unverified', async () => {
		const identity = await social.verifyGoogleIdToken(await googleToken({email_verified: false}), null);
		expect(identity.emailVerified).toBe(false);
	});

	it('is off, not crashing, when no client id is configured', async () => {
		delete process.env.GOOGLE_WEB_CLIENT_ID;
		delete process.env.GOOGLE_IOS_CLIENT_ID;
		expect(social.googleConfigured()).toBe(false);
		await expectInvalid(social.verifyGoogleIdToken(await googleToken(), null), 'PROVIDER_NOT_CONFIGURED');
	});
});

describe('verifyAppleIdToken', () => {
	it('maps string booleans and flags the relay address', async () => {
		const identity = await social.verifyAppleIdToken(await appleToken(), null);
		expect(identity).toMatchObject({
			provider: 'apple',
			subject: 'a-sub',
			email: 'x7@privaterelay.appleid.com',
			emailVerified: true,
			isPrivateRelay: true,
			firstName: null,
		});
	});

	it('accepts the services id (web) as audience', async () => {
		const token = await appleToken({}, {aud: 'com.zktimer.web'});
		await expect(social.verifyAppleIdToken(token, null)).resolves.toMatchObject({subject: 'a-sub'});
		expect(social.appleClientIdFromIdToken(token)).toBe('com.zktimer.web');
	});

	it('rejects a wrong audience and a wrong issuer', async () => {
		await expectInvalid(social.verifyAppleIdToken(await appleToken({}, {aud: 'com.other.app'}), null));
		await expectInvalid(social.verifyAppleIdToken(await appleToken({}, {iss: 'https://accounts.google.com'}), null));
	});

	it('rejects a Google-signed token presented as Apple', async () => {
		const token = await sign(googleKey, 'g1', {sub: 'x'}, {iss: 'https://appleid.apple.com', aud: 'com.zktimer.app'});
		await expectInvalid(social.verifyAppleIdToken(token, null));
	});

	it('rejects an expired token', async () => {
		await expectInvalid(social.verifyAppleIdToken(await appleToken({}, {exp: Math.floor(Date.now() / 1000) - 60}), null));
	});

	it('checks the raw nonce', async () => {
		await expect(social.verifyAppleIdToken(await appleToken({nonce: 'raw-nonce'}), 'raw-nonce')).resolves.toBeTruthy();
		await expectInvalid(social.verifyAppleIdToken(await appleToken({nonce: 'raw-nonce'}), 'different'));
	});

	it('a normal Apple address is not a relay', async () => {
		const identity = await social.verifyAppleIdToken(
			await appleToken({email: 'me@icloud.com', is_private_email: false}),
			null
		);
		expect(identity.isPrivateRelay).toBe(false);
	});
});
