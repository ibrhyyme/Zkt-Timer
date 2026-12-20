import crypto from 'crypto';
import {Request, Response, Router} from 'express';
import bodyParser from 'body-parser';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import {
	SOCIAL_ERROR_PARAM,
	SOCIAL_LINKED_PARAM,
	SOCIAL_SIGNUP_ROUTE,
	SocialProvider,
	VerifiedSocialIdentity,
	socialCallbackPath,
	socialStartPath,
} from '../../shared/social_auth';
import {
	appleConfigured,
	completeSocialSignIn,
	exchangeAppleCode,
	googleConfigured,
	isSocialLoginEnabled,
	verifyAppleIdToken,
	verifyGoogleIdToken,
} from '../services/social_auth';
import {getMe} from '../util/auth';
import {getUserById} from '../models/user_account';
import {checkRateLimit} from '../services/rate_limit';
import {extractIp} from '../util/request';
import {logger} from '../services/logger';
import {getRedisPubClient} from '../services/redis';
import {requireCsrfHeader} from '../middlewares/csrf';
import {createI18nInstance} from '../i18n_server';
import {parseAcceptLanguage, pickSupportedLanguage} from '../../shared/i18n_language';

/**
 * Web redirect flow for Google and Apple sign-in (native apps use the plugin and GraphQL).
 *
 *   GET  /api/auth/:provider/start?redirect=<same-origin path>&mode=login|link
 *   GET  /api/auth/google/callback   (Google redirects back with ?code&state)
 *   POST /api/auth/apple/callback    (Apple posts code, id_token, state, user as a form)
 *
 * Everything the callback needs (state, PKCE verifier, nonce, mode, redirect, the user
 * being linked) travels in one signed, httpOnly cookie scoped to the callback path. The
 * provider only sees a random `state`; the callback compares it with the cookie, which
 * binds the response to the browser that started the flow (login CSRF).
 *
 * Apple's callback is a cross-site form POST: a sameSite=lax cookie does not come along,
 * so Apple's state cookie is sameSite=none + secure. It holds no session, only flow state,
 * and is useless without Apple's matching code. The session cookie may be missing on that
 * POST too, which is why the user id for link mode and the admin bypass are signed into
 * the state at start, while the user is known.
 *
 * The router is mounted before `requireCsrfHeader` in app.ts: Apple's POST carries no CSRF
 * header and cannot. The state check above is its CSRF protection.
 */

const jwtSecret = (process as any).env.JWT_SECRET as string;
const STATE_TTL_S = 10 * 60;
const STATE_COOKIE = (provider: SocialProvider) => `social_oauth_${provider}`;
const PROVIDER_TIMEOUT_MS = 10000;

const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const APPLE_AUTHORIZE_URL = 'https://appleid.apple.com/auth/authorize';

const LOGIN_FAILURE_PATH = '/login';
const LINKED_ACCOUNTS_PATH = '/account/linked-accounts';
// The timer is the site root on the web (client/util/timer_path.ts).
const DEFAULT_LOGIN_REDIRECT = '/';

type Mode = 'login' | 'link';

interface FlowState {
	/** Random state sent to the provider. */
	s: string;
	/** Raw nonce, sent to both providers as is: the verifiers match it exactly. */
	n: string;
	/** PKCE verifier (Google). */
	v: string | null;
	m: Mode;
	/** Sanitized same-origin path to land on after login. */
	r: string | null;
	/** User id being linked (link mode). */
	u: string | null;
	/** Admin at start: passes the social_login_enabled kill switch. */
	a: boolean;
	/** Native relay (Android Apple): the app's PKCE-style challenge; the result goes back as a ticket. */
	c?: string | null;
}

/** Error codes that may reach the URL. Server text never does (phishing via crafted links). */
const URL_SAFE_CODE = /^[A-Za-z_]{1,40}$/;

function base64url(buf: Buffer): string {
	return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomToken(): string {
	return base64url(crypto.randomBytes(32));
}

function isProvider(value: any): value is SocialProvider {
	return value === 'google' || value === 'apple';
}

/** A same-origin path, or null. Rejects absolute and protocol-relative URLs and backslashes. */
export function sanitizeRedirectPath(raw: unknown): string | null {
	if (typeof raw !== 'string' || raw.length === 0 || raw.length > 512) return null;
	if (!raw.startsWith('/') || raw.startsWith('//')) return null;
	if (raw.includes('\\') || /[\u0000-\u001f\u007f]/.test(raw)) return null;
	return raw;
}

function callbackUrl(provider: SocialProvider): string {
	return `${process.env.BASE_URI}${socialCallbackPath(provider)}`;
}

function stateCookieOptions(provider: SocialProvider) {
	const isProduction = process.env.NODE_ENV === 'production';
	return {
		httpOnly: true,
		path: socialCallbackPath(provider),
		// Apple: cross-site form POST, see the header comment. Google: a top-level GET
		// redirect, which lax cookies follow.
		sameSite: provider === 'apple' ? ('none' as const) : ('lax' as const),
		secure: provider === 'apple' || isProduction,
	};
}

function failureRedirect(res: Response, provider: SocialProvider, mode: Mode, code: string): void {
	const safeCode = URL_SAFE_CODE.test(code) ? code : 'failed';
	const base = mode === 'link' ? LINKED_ACCOUNTS_PATH : LOGIN_FAILURE_PATH;
	const params = new URLSearchParams({[SOCIAL_ERROR_PARAM]: safeCode, provider});
	res.redirect(302, `${base}?${params.toString()}`);
}

// --- Native relay ------------------------------------------------------------
// Android has no native Sign in with Apple, so the app runs this web flow in the external
// browser (`start?native=1&challenge=...`). The result cannot travel in the deep link: any
// app may register the zkttimer:// scheme and catch it. So the deep link carries a one-time
// ticket, and the app redeems it with the verifier behind the challenge, which never left it.

const NATIVE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const NATIVE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const NATIVE_TICKET = /^[A-Za-z0-9_-]{43}$/;
const NATIVE_TICKET_TTL_S = 120;
const nativeTicketKey = (ticket: string) => `cd:social:ticket:${ticket}`;

function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Hands the browser back to the app. A page, not a 302: a redirect from Apple's form POST
 * to a custom scheme has no user gesture behind it and browsers may block it, so the page
 * also offers a button (same fallback as the WCA relay).
 */
function nativeRelay(req: Request, res: Response, provider: SocialProvider, params: Record<string, string>): void {
	const link = `zkttimer://oauth/social/${provider}?${new URLSearchParams(params).toString()}`;
	const lang = pickSupportedLanguage(parseAcceptLanguage(req.headers['accept-language'] as string)) || 'en';
	const t = createI18nInstance(lang).t;
	const href = escapeHtml(link);

	res.setHeader('Cache-Control', 'no-store');
	res.status(200).type('html').send(
		`<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8">` +
			`<meta name="viewport" content="width=device-width,initial-scale=1"><title>ZKT Timer</title></head>` +
			`<body style="margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;background:#12141C;color:#fff;font-family:-apple-system,'Segoe UI',Roboto,sans-serif;text-align:center;padding:2rem">` +
			`<span style="font-size:1.05rem;font-weight:600">${escapeHtml(String(t('common.oauth_relay_returning')))}</span>` +
			`<a href="${href}" style="background:#6C63FF;color:#fff;text-decoration:none;padding:.85rem 2.25rem;border-radius:10px;font-weight:600">${escapeHtml(String(t('common.oauth_relay_open_app')))}</a>` +
			`<script>window.location.href=${JSON.stringify(link).replace(/</g, '\\u003c')};</script>` +
			`</body></html>`
	);
}

function nativeFailure(req: Request, res: Response, provider: SocialProvider, code: string): void {
	nativeRelay(req, res, provider, {error: URL_SAFE_CODE.test(code) ? code : 'failed'});
}

/** Failure for a flow already under way: back to the app for a native flow, a web page otherwise. */
function failFlow(req: Request, res: Response, provider: SocialProvider, state: FlowState | null, code: string): void {
	if (state?.c) return nativeFailure(req, res, provider, code);
	failureRedirect(res, provider, state?.m || 'login', code);
}

/** SocialAuthError carries `socialCode`; anything else is a plain failure. */
function errorCode(err: any): string {
	const code = err?.socialCode || err?.extensions?.socialCode;
	return typeof code === 'string' && URL_SAFE_CODE.test(code) ? code : 'failed';
}

async function allowedByRateLimit(req: Request, step: 'start' | 'callback' | 'redeem'): Promise<boolean> {
	const ip = extractIp(req);
	if (!ip) return true;
	const rl = await checkRateLimit(`social_oauth:${step}:ip:${ip}`, 30, 600);
	if (!rl.allowed) logger.warn('Social OAuth rate limit (ip)', {step, count: rl.count});
	return rl.allowed;
}

/** The web flow needs the web client and its secret, on top of what token verification needs. */
function providerConfigured(provider: SocialProvider): boolean {
	if (provider === 'google') {
		return googleConfigured() && !!process.env.GOOGLE_WEB_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;
	}
	return appleConfigured() && !!process.env.APPLE_SERVICES_ID;
}

function notFound(res: Response): void {
	res.status(404).send('Not found');
}

export async function socialStartHandler(req: Request, res: Response): Promise<void> {
	const provider = req.params.provider;
	if (!isProvider(provider)) return notFound(res);
	// Native relay runs in the external browser, where nobody is signed in: login only.
	const nativeChallenge = req.query.native === '1' ? req.query.challenge : null;
	const isNativeRelay = req.query.native === '1';
	const mode: Mode = !isNativeRelay && req.query.mode === 'link' ? 'link' : 'login';
	const fail = (code: string) =>
		isNativeRelay ? nativeFailure(req, res, provider, code) : failureRedirect(res, provider, mode, code);

	try {
		if (isNativeRelay && (typeof nativeChallenge !== 'string' || !NATIVE_CHALLENGE.test(nativeChallenge))) {
			res.status(400).send('Bad request');
			return;
		}

		const me = await getMe(req);
		const isAdmin = !!me?.admin;

		if (!isAdmin && !(await isSocialLoginEnabled())) return notFound(res);
		if (!(await allowedByRateLimit(req, 'start'))) {
			res.status(429).send('Too many requests');
			return;
		}
		if (!providerConfigured(provider)) return fail('PROVIDER_NOT_CONFIGURED');

		if (mode === 'link' && !me) {
			res.redirect(302, `${LOGIN_FAILURE_PATH}?redirect=${encodeURIComponent(LINKED_ACCOUNTS_PATH)}`);
			return;
		}

		const state: FlowState = {
			s: randomToken(),
			n: randomToken(),
			v: provider === 'google' ? randomToken() : null,
			m: mode,
			r: sanitizeRedirectPath(req.query.redirect),
			u: mode === 'link' && me ? me.id : null,
			a: isAdmin,
			c: isNativeRelay ? (nativeChallenge as string) : null,
		};
		const signed = jwt.sign(state, jwtSecret, {algorithm: 'HS256', expiresIn: STATE_TTL_S});
		res.cookie(STATE_COOKIE(provider), signed, {...stateCookieOptions(provider), maxAge: STATE_TTL_S * 1000});

		const params =
			provider === 'google'
				? new URLSearchParams({
						client_id: process.env.GOOGLE_WEB_CLIENT_ID as string,
						redirect_uri: callbackUrl('google'),
						response_type: 'code',
						scope: 'openid email profile',
						state: state.s,
						nonce: state.n,
						code_challenge: base64url(crypto.createHash('sha256').update(state.v as string).digest()),
						code_challenge_method: 'S256',
						prompt: 'select_account',
					})
				: new URLSearchParams({
						client_id: process.env.APPLE_SERVICES_ID as string,
						redirect_uri: callbackUrl('apple'),
						response_type: 'code id_token',
						response_mode: 'form_post',
						scope: 'name email',
						state: state.s,
						nonce: state.n,
					});

		const authorizeUrl = provider === 'google' ? GOOGLE_AUTHORIZE_URL : APPLE_AUTHORIZE_URL;
		res.redirect(302, `${authorizeUrl}?${params.toString()}`);
	} catch (err: any) {
		logger.error('[SocialOAuth] start failed', {provider, error: err?.message});
		fail('failed');
	}
}

/** Reads and clears the flow cookie; null when missing, expired, tampered or not matching. */
function consumeFlowState(req: Request, res: Response, provider: SocialProvider, returnedState: unknown): FlowState | null {
	const raw = req.cookies?.[STATE_COOKIE(provider)];
	res.clearCookie(STATE_COOKIE(provider), stateCookieOptions(provider));
	if (!raw || typeof returnedState !== 'string') return null;

	let state: FlowState;
	try {
		state = jwt.verify(raw, jwtSecret, {algorithms: ['HS256']}) as any;
	} catch {
		return null;
	}

	const a = Buffer.from(String(state?.s || ''));
	const b = Buffer.from(returnedState);
	if (a.length === 0 || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
	return state;
}

async function exchangeGoogleCode(code: string, verifier: string): Promise<string> {
	const body = new URLSearchParams({
		grant_type: 'authorization_code',
		code,
		client_id: process.env.GOOGLE_WEB_CLIENT_ID as string,
		client_secret: process.env.GOOGLE_CLIENT_SECRET as string,
		redirect_uri: callbackUrl('google'),
		code_verifier: verifier,
	});
	// Never log the request: it carries the client secret.
	const res = await axios.post(GOOGLE_TOKEN_URL, body.toString(), {
		headers: {'Content-Type': 'application/x-www-form-urlencoded'},
		timeout: PROVIDER_TIMEOUT_MS,
	});
	const idToken = res?.data?.id_token;
	if (typeof idToken !== 'string') throw new Error('Google token response has no id_token');
	return idToken;
}

/** Apple sends the name once, on the first authorization, as a JSON string field. */
export function parseAppleUserName(raw: unknown): {firstName: string | null; lastName: string | null} {
	const clean = (v: any) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 100) : null);
	if (typeof raw !== 'string' || raw.length > 2000) return {firstName: null, lastName: null};
	try {
		const parsed = JSON.parse(raw);
		return {firstName: clean(parsed?.name?.firstName), lastName: clean(parsed?.name?.lastName)};
	} catch {
		return {firstName: null, lastName: null};
	}
}

function successRedirect(res: Response, provider: SocialProvider, state: FlowState, result: any): void {
	if (state.m === 'link') {
		const params = new URLSearchParams({[SOCIAL_LINKED_PARAM]: provider});
		res.redirect(302, `${LINKED_ACCOUNTS_PATH}?${params.toString()}`);
		return;
	}

	if (result?.needsUsername) {
		const params = new URLSearchParams({provider});
		if (result.suggestedUsername) params.set('username', result.suggestedUsername);
		if (result.isPrivateRelay) params.set('relay', '1');
		res.redirect(302, `${SOCIAL_SIGNUP_ROUTE}?${params.toString()}`);
		return;
	}

	if (result?.success) {
		res.redirect(302, sanitizeRedirectPath(state.r) || DEFAULT_LOGIN_REDIRECT);
		return;
	}

	failureRedirect(res, provider, 'login', 'failed');
}

async function finishSignIn(
	req: Request,
	res: Response,
	provider: SocialProvider,
	state: FlowState,
	identity: VerifiedSocialIdentity,
	apple: {refreshToken: string | null; clientId: string} | null
): Promise<void> {
	let loggedInUser: Awaited<ReturnType<typeof getUserById>> | null = null;
	if (state.m === 'link') {
		loggedInUser = state.u ? await getUserById(state.u) : null;
		if (!loggedInUser) return failureRedirect(res, provider, 'link', 'not_logged_in');
	}

	const opts = {
		loggedInUser,
		appleRefreshToken: apple?.refreshToken ?? null,
		appleClientId: apple?.clientId ?? null,
	};

	if (!state.c) {
		const result = await completeSocialSignIn(req, res, identity, opts);
		return successRedirect(res, provider, state, result);
	}

	// Native relay: the request acts for the app, so tokens come back in the result the way
	// they do for a WebView (isWebView drives sessionTokenForBody / pendingSignupTokenForBody).
	// The cookies that sets belong to the app, not to this browser: drop them and keep only
	// the flow cookie's clearing.
	(req as any).isWebView = true;
	const result = await completeSocialSignIn(req, res, identity, opts);
	res.removeHeader('Set-Cookie');
	res.removeHeader('X-Session-Token');
	res.clearCookie(STATE_COOKIE(provider), stateCookieOptions(provider));

	const ticket = randomToken();
	await getRedisPubClient().set(
		nativeTicketKey(ticket),
		JSON.stringify({challenge: state.c, result}),
		'EX',
		NATIVE_TICKET_TTL_S
	);
	nativeRelay(req, res, provider, {ticket});
}

/** Shared entry checks for both callbacks. Returns the flow state, or null once it has answered. */
async function beginCallback(
	req: Request,
	res: Response,
	provider: SocialProvider,
	input: {state: unknown; error: unknown}
): Promise<FlowState | null> {
	const state = consumeFlowState(req, res, provider, input.state);

	if (!state?.a && !(await isSocialLoginEnabled())) {
		notFound(res);
		return null;
	}
	if (!(await allowedByRateLimit(req, 'callback'))) {
		res.status(429).send('Too many requests');
		return null;
	}
	// Google: access_denied. Apple: user_cancelled_authorize. Both are the member pressing cancel.
	if (input.error) {
		const cancelled = input.error === 'access_denied' || input.error === 'user_cancelled_authorize';
		failFlow(req, res, provider, state, cancelled ? 'access_denied' : 'failed');
		return null;
	}
	if (!state) {
		failFlow(req, res, provider, null, 'state_mismatch');
		return null;
	}
	return state;
}

export async function googleCallbackHandler(req: Request, res: Response): Promise<void> {
	let state: FlowState | null = null;
	try {
		state = await beginCallback(req, res, 'google', {state: req.query.state, error: req.query.error});
		if (!state) return;

		const code = req.query.code;
		if (typeof code !== 'string' || !code) return failFlow(req, res, 'google', state, 'failed');

		const idToken = await exchangeGoogleCode(code, state.v as string);
		const identity = await verifyGoogleIdToken(idToken, state.n);
		await finishSignIn(req, res, 'google', state, identity, null);
	} catch (err: any) {
		logger.warn('[SocialOAuth] google callback failed', {code: errorCode(err), error: err?.message});
		if (!res.headersSent) failFlow(req, res, 'google', state, errorCode(err));
	}
}

export async function appleCallbackHandler(req: Request, res: Response): Promise<void> {
	let state: FlowState | null = null;
	try {
		const body = req.body || {};
		state = await beginCallback(req, res, 'apple', {state: body.state, error: body.error});
		if (!state) return;

		const code = body.code;
		const postedIdToken = body.id_token;
		if (typeof code !== 'string' || !code || typeof postedIdToken !== 'string' || !postedIdToken) {
			return failFlow(req, res, 'apple', state, 'failed');
		}

		// The posted card carries our nonce (response_type includes id_token), so it is the one
		// verified. The code exchange is for the refresh token that account deletion revokes;
		// its card must name the same Apple user, or the code belongs to another sign-in.
		const identity = await verifyAppleIdToken(postedIdToken, state.n);
		const clientId = process.env.APPLE_SERVICES_ID as string;
		const exchanged = await exchangeAppleCode(code, clientId, callbackUrl('apple'));
		const exchangedSub = (jwt.decode(exchanged.idToken) as any)?.sub;
		if (exchangedSub !== identity.subject) return failFlow(req, res, 'apple', state, 'INVALID_TOKEN');

		const name = parseAppleUserName(body.user);
		const withName: VerifiedSocialIdentity = {
			...identity,
			firstName: identity.firstName || name.firstName,
			lastName: identity.lastName || name.lastName,
		};

		await finishSignIn(req, res, 'apple', state, withName, {refreshToken: exchanged.refreshToken, clientId});
	} catch (err: any) {
		logger.warn('[SocialOAuth] apple callback failed', {code: errorCode(err), error: err?.message});
		if (!res.headersSent) failFlow(req, res, 'apple', state, errorCode(err));
	}
}

/**
 * POST /api/auth/social/redeem {ticket, verifier}: the app trades the deep link's ticket for
 * the sign-in result. One attempt per ticket: it is deleted before the verifier is checked,
 * so a caught deep link cannot be brute-forced.
 */
export async function socialRedeemHandler(req: Request, res: Response): Promise<void> {
	const invalid = () => {
		res.status(400).json({error: 'invalid_ticket'});
	};

	try {
		if (!(await allowedByRateLimit(req, 'redeem'))) {
			res.status(429).json({error: 'rate_limited'});
			return;
		}

		const {ticket, verifier} = req.body || {};
		if (typeof ticket !== 'string' || !NATIVE_TICKET.test(ticket)) return invalid();
		if (typeof verifier !== 'string' || !NATIVE_VERIFIER.test(verifier)) return invalid();

		const [[, raw]] = (await getRedisPubClient()
			.multi()
			.get(nativeTicketKey(ticket))
			.del(nativeTicketKey(ticket))
			.exec()) as any;
		if (typeof raw !== 'string') return invalid();

		const stored = JSON.parse(raw);
		const expected = Buffer.from(String(stored?.challenge || ''));
		const actual = Buffer.from(base64url(crypto.createHash('sha256').update(verifier).digest()));
		if (expected.length === 0 || expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
			logger.warn('[SocialOAuth] native ticket verifier mismatch');
			return invalid();
		}

		const result = stored.result || {};
		if (result.sessionToken) res.setHeader('X-Session-Token', result.sessionToken);
		res.setHeader('Cache-Control', 'no-store');
		res.json(result);
	} catch (err: any) {
		logger.error('[SocialOAuth] redeem failed', {error: err?.message});
		res.status(500).json({error: 'failed'});
	}
}

export const SOCIAL_REDEEM_PATH = '/api/auth/social/redeem';

/** Mounted in app.ts before requireCsrfHeader; see the header comment. */
export const socialOAuthRouter = Router();
socialOAuthRouter.get(socialStartPath(':provider' as SocialProvider), socialStartHandler);
socialOAuthRouter.get(socialCallbackPath('google'), googleCallbackHandler);
socialOAuthRouter.post(
	socialCallbackPath('apple'),
	bodyParser.urlencoded({extended: false, limit: '16kb'}),
	appleCallbackHandler
);
// Called by the app with JSON, so the usual CSRF check applies here.
socialOAuthRouter.post(SOCIAL_REDEEM_PATH, requireCsrfHeader, socialRedeemHandler);
