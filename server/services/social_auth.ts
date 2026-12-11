import crypto from 'crypto';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import {createRemoteJWKSet, decodeJwt, importPKCS8, jwtVerify, JWTPayload, SignJWT} from 'jose';
import type {SocialProvider, SocialSignInResult, VerifiedSocialIdentity} from '../../shared/social_auth';
import {getPrisma} from '../database';
import {getSiteConfig} from '../models/site_config';
import {getUserByEmail, getUserById, getUserByUsername} from '../models/user_account';
import {getJwtString, pendingSignupTokenForBody, setSessionCookie, sessionTokenForBody} from '../util/auth';
import {validateName} from '../util/name_validation';
import GraphQLError from '../util/graphql_error';
import {ErrorCode} from '../constants/errors';
import {sendSocialLinkedEmail} from './social_link_mail';
import {getRedisPubClient} from './redis';
import {logger} from './logger';

// Google + Apple sign-in. Product rules: .claude/skills/security/SKILL.md,
// "Planned: Google + Apple sign-in". Both the native GraphQL path
// (SocialAuth.resolver.ts) and the web redirect path (server/api/social_oauth.ts)
// end in completeSocialSignIn, so the account-merge rules live in one place.

export const SOCIAL_PENDING_COOKIE = 'social_pending';
export const SOCIAL_PENDING_EXPIRY = 15 * 60; // seconds

const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const APPLE_ISSUER = 'https://appleid.apple.com';
const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys';
const APPLE_TOKEN_URL = 'https://appleid.apple.com/auth/token';
const APPLE_REVOKE_URL = 'https://appleid.apple.com/auth/revoke';
const APPLE_HTTP_TIMEOUT_MS = 10000;

export type SocialErrorCode =
	| 'SOCIAL_LOGIN_DISABLED'
	| 'PROVIDER_NOT_CONFIGURED'
	| 'INVALID_TOKEN'
	| 'IDENTITY_LINKED_ELSEWHERE'
	| 'PROVIDER_ALREADY_LINKED'
	| 'EMAIL_ALREADY_REGISTERED'
	| 'EMAIL_MISSING'
	| 'EMAIL_NOT_VERIFIED'
	| 'APPLE_EXCHANGE_FAILED'
	| 'LAST_SIGN_IN_METHOD';

const SOCIAL_ERROR_TEXT: Record<SocialErrorCode, string> = {
	SOCIAL_LOGIN_DISABLED: 'Google ve Apple ile giris su an kapali.',
	PROVIDER_NOT_CONFIGURED: 'Bu giris yontemi su an kullanilamiyor.',
	INVALID_TOKEN: 'Giris dogrulanamadi. Lutfen tekrar deneyin.',
	IDENTITY_LINKED_ELSEWHERE: 'Bu hesap baska bir kullaniciya bagli.',
	PROVIDER_ALREADY_LINKED: 'Hesabina bu saglayicidan baska bir hesap zaten bagli.',
	EMAIL_ALREADY_REGISTERED: 'Bu e-posta ile kayitli bir hesap var. Sifrenle giris yap, sonra Bagli Hesaplar\'dan bagla.',
	EMAIL_MISSING: 'Saglayici e-posta adresi paylasmadi.',
	EMAIL_NOT_VERIFIED: 'Saglayici bu e-posta adresini dogrulamamis. Once saglayicida dogrula ya da e-postayla kayit ol.',
	APPLE_EXCHANGE_FAILED: 'Apple girisi tamamlanamadi. Lutfen tekrar deneyin.',
	LAST_SIGN_IN_METHOD: 'Bu, hesabina girmenin tek yolu. Kaldirmadan once bir sifre belirle.',
};

/**
 * Error with a stable machine code. GraphQL clients read `extensions.socialCode`; the
 * web redirect path carries `socialCode` in the callback URL.
 */
export class SocialAuthError extends GraphQLError {
	socialCode: SocialErrorCode;

	constructor(socialCode: SocialErrorCode, extra?: {[key: string]: any}) {
		super(ErrorCode.BAD_INPUT, SOCIAL_ERROR_TEXT[socialCode], {
			socialCode,
			i18nKey: `social_login.errors.${socialCode.toLowerCase()}`,
			...extra,
		});
		this.socialCode = socialCode;
	}
}

// --- Configuration ---------------------------------------------------------
// Read on every call, never at module scope: missing env means the feature is off,
// not a crash at boot, and tests set the variables per case.

function env(name: string): string | null {
	const value = process.env[name];
	return value && value.trim() ? value.trim() : null;
}

function googleAudiences(): string[] {
	return [env('GOOGLE_WEB_CLIENT_ID'), env('GOOGLE_IOS_CLIENT_ID')].filter(Boolean) as string[];
}

function appleBundleId(): string {
	return env('APPLE_BUNDLE_ID') || 'com.zktimer.app';
}

function appleAudiences(): string[] {
	return [appleBundleId(), env('APPLE_SERVICES_ID')].filter(Boolean) as string[];
}

export function googleConfigured(): boolean {
	return googleAudiences().length > 0;
}

/** Verifying an Apple token needs no secret, but the code exchange (and revocation) does. */
export function appleConfigured(): boolean {
	return Boolean(env('APPLE_TEAM_ID') && env('APPLE_KEY_ID') && env('APPLE_PRIVATE_KEY'));
}

export async function isSocialLoginEnabled(): Promise<boolean> {
	const config = await getSiteConfig();
	return Boolean(config.social_login_enabled);
}

// --- ID token verification -------------------------------------------------

let googleJwks: ReturnType<typeof createRemoteJWKSet> | null = null;
let appleJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getGoogleJwks() {
	if (!googleJwks) googleJwks = createRemoteJWKSet(new URL(GOOGLE_JWKS_URL));
	return googleJwks;
}

function getAppleJwks() {
	if (!appleJwks) appleJwks = createRemoteJWKSet(new URL(APPLE_JWKS_URL));
	return appleJwks;
}

/** Apple sends some boolean claims as the strings "true" / "false". */
function claimBool(value: unknown): boolean {
	return value === true || value === 'true';
}

function claimString(value: unknown, max: number): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	return trimmed ? trimmed.slice(0, max) : null;
}

/**
 * An ID token is accepted once. The nonce is generated by the client, so on its own it
 * cannot stop a captured token from being replayed within its lifetime; this can.
 * Fails closed like checkRateLimit when Redis is unreachable.
 */
async function claimTokenOnce(idToken: string, exp: number | undefined): Promise<boolean> {
	const client = getRedisPubClient();
	if (!client) return false;
	const ttl = Math.max(60, (exp || 0) - Math.floor(Date.now() / 1000));
	const key = `cd:social_idt:${crypto.createHash('sha256').update(idToken).digest('hex')}`;
	try {
		return (await client.set(key, '1', 'EX', ttl, 'NX')) === 'OK';
	} catch {
		return false;
	}
}

async function verifyIdToken(
	idToken: string,
	jwks: ReturnType<typeof createRemoteJWKSet>,
	issuer: string | string[],
	audience: string[]
): Promise<JWTPayload> {
	if (!idToken || typeof idToken !== 'string' || !audience.length) {
		throw new SocialAuthError('INVALID_TOKEN');
	}
	let payload: JWTPayload;
	try {
		({payload} = await jwtVerify(idToken, jwks, {issuer, audience, algorithms: ['RS256']}));
		if (!payload.sub) throw new Error('missing sub');
	} catch (e: any) {
		// The reason (expired, wrong audience, bad signature) is safe to log; the token is not.
		logger.warn('[SocialAuth] ID token rejected', {reason: e?.code || e?.message});
		throw new SocialAuthError('INVALID_TOKEN');
	}
	if (!(await claimTokenOnce(idToken, payload.exp))) {
		logger.warn('[SocialAuth] ID token reused or Redis unavailable');
		throw new SocialAuthError('INVALID_TOKEN');
	}
	return payload;
}

export async function verifyGoogleIdToken(idToken: string, nonce: string | null): Promise<VerifiedSocialIdentity> {
	if (!googleConfigured()) throw new SocialAuthError('PROVIDER_NOT_CONFIGURED');
	const payload = await verifyIdToken(idToken, getGoogleJwks(), GOOGLE_ISSUERS, googleAudiences());

	if (nonce && payload.nonce !== nonce) {
		logger.warn('[SocialAuth] Google nonce mismatch');
		throw new SocialAuthError('INVALID_TOKEN');
	}

	const email = claimString(payload.email, 254)?.toLowerCase() ?? null;
	return {
		provider: 'google',
		subject: String(payload.sub),
		email,
		emailVerified: Boolean(email) && claimBool(payload.email_verified),
		isPrivateRelay: false,
		firstName: claimString(payload.given_name, 100),
		lastName: claimString(payload.family_name, 100),
	};
}

export async function verifyAppleIdToken(idToken: string, nonce: string | null): Promise<VerifiedSocialIdentity> {
	const payload = await verifyIdToken(idToken, getAppleJwks(), APPLE_ISSUER, appleAudiences());

	// The client hands the provider its raw nonce and the plugin does not hash it
	// (@capgo/capacitor-social-login 8.7.13, iOS and Android), so the claim is the raw value.
	if (nonce && payload.nonce !== nonce) {
		logger.warn('[SocialAuth] Apple nonce mismatch');
		throw new SocialAuthError('INVALID_TOKEN');
	}

	const email = claimString(payload.email, 254)?.toLowerCase() ?? null;
	return {
		provider: 'apple',
		subject: String(payload.sub),
		email,
		emailVerified: Boolean(email) && claimBool(payload.email_verified),
		isPrivateRelay:
			claimBool(payload.is_private_email) || Boolean(email && email.endsWith('@privaterelay.appleid.com')),
		// Apple never puts the name in the token; the client sends it on first authorization.
		firstName: null,
		lastName: null,
	};
}

/**
 * The `aud` of an Apple ID token, when it is one of our client ids. Use it on a token
 * that has already passed verifyAppleIdToken, to pick the client id for the code
 * exchange (bundle id from the iOS app, services id from the web flow).
 */
export function appleClientIdFromIdToken(idToken: string): string | null {
	try {
		const aud = decodeJwt(idToken).aud;
		const list = Array.isArray(aud) ? aud : [aud];
		return list.find((a) => typeof a === 'string' && appleAudiences().includes(a)) || null;
	} catch {
		return null;
	}
}

// --- Apple code exchange and revocation -------------------------------------

async function appleClientSecret(clientId: string): Promise<string> {
	const teamId = env('APPLE_TEAM_ID');
	const keyId = env('APPLE_KEY_ID');
	const privateKey = env('APPLE_PRIVATE_KEY');
	if (!teamId || !keyId || !privateKey) throw new SocialAuthError('PROVIDER_NOT_CONFIGURED');

	// Env files and CI secrets often carry the PEM on one line with literal \n.
	const key = await importPKCS8(privateKey.replace(/\\n/g, '\n'), 'ES256');
	return new SignJWT({})
		.setProtectedHeader({alg: 'ES256', kid: keyId})
		.setIssuer(teamId)
		.setSubject(clientId)
		.setAudience(APPLE_ISSUER)
		.setIssuedAt()
		.setExpirationTime('5m')
		.sign(key);
}

export async function exchangeAppleCode(
	code: string,
	clientId: string,
	redirectUri: string | null
): Promise<{idToken: string; refreshToken: string | null}> {
	if (!code || !clientId) throw new SocialAuthError('APPLE_EXCHANGE_FAILED');
	const clientSecret = await appleClientSecret(clientId);

	const body = new URLSearchParams({
		client_id: clientId,
		client_secret: clientSecret,
		code,
		grant_type: 'authorization_code',
	});
	if (redirectUri) body.set('redirect_uri', redirectUri);

	try {
		const res = await axios.post(APPLE_TOKEN_URL, body.toString(), {
			headers: {'Content-Type': 'application/x-www-form-urlencoded'},
			timeout: APPLE_HTTP_TIMEOUT_MS,
		});
		const idToken = res.data?.id_token;
		if (!idToken || typeof idToken !== 'string') throw new Error('no id_token');
		return {idToken, refreshToken: typeof res.data?.refresh_token === 'string' ? res.data.refresh_token : null};
	} catch (e: any) {
		// Apple's error body is {error: 'invalid_grant'} and carries no secret; the request body does.
		logger.warn('[SocialAuth] Apple code exchange failed', {
			status: e?.response?.status,
			error: e?.response?.data?.error || e?.message,
		});
		throw new SocialAuthError('APPLE_EXCHANGE_FAILED');
	}
}

/** Revokes an Apple grant (account deletion, unlink). Never throws; false when it did not go through. */
export async function revokeAppleToken(refreshToken: string, clientId: string): Promise<boolean> {
	if (!refreshToken || !clientId || !appleConfigured()) return false;
	try {
		const body = new URLSearchParams({
			client_id: clientId,
			client_secret: await appleClientSecret(clientId),
			token: refreshToken,
			token_type_hint: 'refresh_token',
		});
		await axios.post(APPLE_REVOKE_URL, body.toString(), {
			headers: {'Content-Type': 'application/x-www-form-urlencoded'},
			timeout: APPLE_HTTP_TIMEOUT_MS,
		});
		return true;
	} catch (e: any) {
		logger.warn('[SocialAuth] Apple revoke failed', {
			status: e?.response?.status,
			error: e?.response?.data?.error || e?.message,
		});
		return false;
	}
}

// --- Usernames and names ----------------------------------------------------

export const USERNAME_MIN = 2;
export const USERNAME_MAX = 18;

/** Same rules as the email, WCA and ZKT signup paths. Returns an error message or null. */
export function usernameError(username: string): string | null {
	if (!username || username.length < USERNAME_MIN) return 'Kullanici adi en az 2 karakter olmalidir';
	if (username.length > USERNAME_MAX) return 'Kullanici adi en fazla 18 karakter olabilir';
	if (!/^[a-zA-Z0-9_]+$/.test(username)) return 'Kullanici adi sadece harf, rakam ve alt cizgi icerebilir';
	return null;
}

const TURKISH_FOLD: Record<string, string> = {ı: 'i', İ: 'I', ş: 's', Ş: 'S', ğ: 'g', Ğ: 'G', ç: 'c', Ç: 'C', ö: 'o', Ö: 'O', ü: 'u', Ü: 'U'};

/** "Ayşe Yılmaz" -> "AyseYilmaz": the base a suggestion starts from, before uniqueness. */
export function usernameBase(firstName: string | null, lastName: string | null, email: string | null): string {
	const fold = (s: string) =>
		s
			.replace(/[ıİşŞğĞçÇöÖüÜ]/g, (c) => TURKISH_FOLD[c])
			.normalize('NFD')
			.replace(/[̀-ͯ]/g, '')
			.replace(/[^a-zA-Z0-9_]/g, '');

	const fromName = fold(`${firstName || ''}${lastName || ''}`);
	if (fromName.length >= USERNAME_MIN) return fromName.slice(0, USERNAME_MAX);
	const fromFirst = fold(firstName || '');
	if (fromFirst.length >= USERNAME_MIN) return fromFirst.slice(0, USERNAME_MAX);
	// Never from a relay address: its local part is random characters.
	if (email && !email.endsWith('@privaterelay.appleid.com')) {
		const fromEmail = fold(email.split('@')[0]);
		if (fromEmail.length >= USERNAME_MIN) return fromEmail.slice(0, USERNAME_MAX);
	}
	return 'cuber';
}

async function usernameTaken(username: string): Promise<boolean> {
	const owners = await getUserByUsername(username);
	return Boolean(owners && owners.length);
}

/** A free username to prefill the completion screen with; the user can still change it. */
export async function suggestUsername(
	firstName: string | null,
	lastName: string | null,
	email: string | null
): Promise<string> {
	const base = usernameBase(firstName, lastName, email);
	if (!(await usernameTaken(base))) return base;
	for (let n = 2; n < 100; n++) {
		const suffix = String(n);
		const candidate = base.slice(0, USERNAME_MAX - suffix.length) + suffix;
		if (!(await usernameTaken(candidate))) return candidate;
	}
	const suffix = String(1000 + crypto.randomInt(9000));
	return base.slice(0, USERNAME_MAX - suffix.length) + suffix;
}

/** Provider names go into the account as first/last name only if the signup form would accept them. */
export function cleanPersonName(value: string | null | undefined): string {
	const trimmed = (value || '').trim();
	return trimmed && !validateName(trimmed, 'name') ? trimmed : '';
}

// --- Pending signup ----------------------------------------------------------

export interface SocialPendingPayload {
	provider: SocialProvider;
	subject: string;
	email: string;
	emailVerified: boolean;
	isPrivateRelay: boolean;
	firstName: string | null;
	lastName: string | null;
	appleRefreshToken: string | null;
	appleClientId: string | null;
}

function jwtSecret(): string {
	return process.env.JWT_SECRET as string;
}

export function readSocialPendingPayload(token: string | undefined | null): SocialPendingPayload | null {
	if (!token) return null;
	try {
		const payload = jwt.verify(token, jwtSecret(), {algorithms: ['HS256']}) as any;
		return payload && payload.kind === 'social_pending' ? (payload as SocialPendingPayload) : null;
	} catch {
		return null;
	}
}

export function clearSocialPendingCookie(res: any) {
	res.clearCookie(SOCIAL_PENDING_COOKIE, {sameSite: 'none' as const, secure: true});
}

// --- Linking -----------------------------------------------------------------

interface SignInOptions {
	/** Set when a signed-in user links from Linked Accounts: link mode, the session stays as is. */
	loggedInUser?: {id: string; admin?: boolean} | null;
	/** Apple only: from exchangeAppleCode, kept for revocation on account deletion. */
	appleRefreshToken?: string | null;
	appleClientId?: string | null;
}

function appleTokenFields(identity: VerifiedSocialIdentity, opts: SignInOptions) {
	if (identity.provider !== 'apple' || !opts.appleRefreshToken) return {};
	return {apple_refresh_token: opts.appleRefreshToken, apple_client_id: opts.appleClientId || null};
}

/** Inserts the SocialIdentity row. Unique violations become the matching social error. */
export async function createSocialIdentity(
	userId: string,
	identity: VerifiedSocialIdentity,
	opts: SignInOptions
): Promise<void> {
	const prisma = getPrisma();
	const sameProvider = await prisma.socialIdentity.findFirst({
		where: {user_id: userId, provider: identity.provider},
		select: {id: true},
	});
	// Callers look the identity itself up first, so a row here holds a different subject.
	if (sameProvider) throw new SocialAuthError('PROVIDER_ALREADY_LINKED');
	try {
		await prisma.socialIdentity.create({
			data: {
				user_id: userId,
				provider: identity.provider,
				subject: identity.subject,
				email: identity.email,
				...appleTokenFields(identity, opts),
			},
		});
	} catch (e: any) {
		if (e?.code === 'P2002') {
			// Lost a race with a parallel request: either the identity or this user's slot.
			const target = String(e?.meta?.target || '');
			throw new SocialAuthError(target.includes('user_id') ? 'PROVIDER_ALREADY_LINKED' : 'IDENTITY_LINKED_ELSEWHERE');
		}
		throw e;
	}
}

function startSession(req: any, res: any, user: any): SocialSignInResult {
	const jwtToken = getJwtString(user);
	setSessionCookie(req, res, jwtToken);
	return {success: true, needsUsername: false, sessionToken: sessionTokenForBody(req, jwtToken) ?? null};
}

function assertEnabledFor(enabled: boolean, user: {admin?: boolean} | null | undefined) {
	if (!enabled && !user?.admin) throw new SocialAuthError('SOCIAL_LOGIN_DISABLED');
}

/**
 * Turns a verified provider identity into a session, a link, or a pending signup.
 * Order (owner rules, 2026-12-11):
 *  0. Signed in (link mode): attach to that account; an identity on another account is a conflict.
 *  1. Known identity: log in.
 *  2. Same email, both sides verified: link, mail the owner, log in.
 *  3. Same email, our account unverified: the provider is the verification. Mark it
 *     verified and clear the password (someone else may have pre-created it with this
 *     address), link, mail, log in.
 *  4. Otherwise: pending signup, the completion screen asks for a username and consent.
 * While social_login_enabled is off only admins get through.
 */
export async function completeSocialSignIn(
	req: any,
	res: any,
	identity: VerifiedSocialIdentity,
	opts: SignInOptions = {}
): Promise<SocialSignInResult> {
	const prisma = getPrisma();
	const enabled = await isSocialLoginEnabled();
	const linked = await prisma.socialIdentity.findUnique({
		where: {provider_subject: {provider: identity.provider, subject: identity.subject}},
	});
	const appleFields = appleTokenFields(identity, opts);

	// 0. Link mode
	const loggedInUser = opts.loggedInUser;
	if (loggedInUser) {
		assertEnabledFor(enabled, loggedInUser);
		if (linked) {
			if (linked.user_id !== loggedInUser.id) throw new SocialAuthError('IDENTITY_LINKED_ELSEWHERE');
			if (Object.keys(appleFields).length) {
				await prisma.socialIdentity.update({where: {id: linked.id}, data: appleFields});
			}
			return {success: true, needsUsername: false};
		}
		await createSocialIdentity(loggedInUser.id, identity, opts);
		const owner = await getUserById(loggedInUser.id);
		await sendSocialLinkedEmail(owner as any, identity.provider);
		logger.info('[SocialAuth] linked from settings', {provider: identity.provider, userId: loggedInUser.id});
		return {success: true, needsUsername: false};
	}

	// 1. Known identity
	if (linked) {
		const user = await getUserById(linked.user_id);
		if (user) {
			assertEnabledFor(enabled, user);
			if (Object.keys(appleFields).length) {
				await prisma.socialIdentity.update({where: {id: linked.id}, data: appleFields});
			}
			return startSession(req, res, user);
		}
	}

	// 2 + 3. Email match
	const existing = identity.email ? await getUserByEmail(identity.email) : null;
	if (existing) {
		// An address the provider has not confirmed proves nothing about the mailbox.
		if (!identity.emailVerified) {
			throw new SocialAuthError('EMAIL_ALREADY_REGISTERED', {provider: identity.provider, email: identity.email});
		}
		assertEnabledFor(enabled, existing);

		// Link first: a refusal (another Google account already on this one) must leave
		// the account untouched, password included.
		await createSocialIdentity(existing.id, identity, opts);

		if (!existing.email_verified) {
			await prisma.userAccount.update({
				where: {id: existing.id},
				data: {email_verified: true, password: null, tokens_valid_after: new Date()},
			});
			logger.info('[SocialAuth] unverified account claimed, password cleared', {
				provider: identity.provider,
				userId: existing.id,
			});
		}

		await sendSocialLinkedEmail(existing as any, identity.provider);
		logger.info('[SocialAuth] linked by email', {provider: identity.provider, userId: existing.id});
		return startSession(req, res, existing);
	}

	// 4. New account
	if (!enabled) throw new SocialAuthError('SOCIAL_LOGIN_DISABLED');
	if (!identity.email) throw new SocialAuthError('EMAIL_MISSING');
	// An address the provider has not confirmed proves nothing, and an unverified account
	// with no password could neither verify nor survive the 30-minute unverified cleanup.
	if (!identity.emailVerified) throw new SocialAuthError('EMAIL_NOT_VERIFIED');

	const firstName = cleanPersonName(identity.firstName) || null;
	const lastName = cleanPersonName(identity.lastName) || null;
	const pending: SocialPendingPayload & {kind: 'social_pending'} = {
		kind: 'social_pending',
		provider: identity.provider,
		subject: identity.subject,
		email: identity.email,
		emailVerified: identity.emailVerified,
		isPrivateRelay: identity.isPrivateRelay,
		firstName,
		lastName,
		appleRefreshToken: identity.provider === 'apple' ? opts.appleRefreshToken || null : null,
		appleClientId: identity.provider === 'apple' ? opts.appleClientId || null : null,
	};
	const pendingToken = jwt.sign(pending, jwtSecret(), {algorithm: 'HS256', expiresIn: SOCIAL_PENDING_EXPIRY});
	// sameSite none: the web flow lands here from a cross-site POST (Apple form_post),
	// same as wca_pending. httpOnly + short-lived + signed.
	res.cookie(SOCIAL_PENDING_COOKIE, pendingToken, {
		httpOnly: true,
		maxAge: SOCIAL_PENDING_EXPIRY * 1000,
		sameSite: 'none' as const,
		secure: true,
	});

	return {
		success: false,
		needsUsername: true,
		// iOS native never keeps the cookie above (third-party under ITP).
		pendingToken: pendingSignupTokenForBody(req, pendingToken) ?? null,
		suggestedUsername: await suggestUsername(firstName, lastName, identity.email),
		firstName,
		lastName,
		email: identity.email,
		isPrivateRelay: identity.isPrivateRelay,
	};
}
