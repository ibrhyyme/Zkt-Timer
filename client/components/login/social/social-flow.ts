// Client side of Google / Apple sign-in that does not render anything: URLs, the
// visibility rule and error codes. Kept free of React so Jest can cover it.
// Product rules: .claude/skills/security/SKILL.md, "Planned: Google + Apple sign-in".
import {
	SOCIAL_ERROR_PARAM,
	SOCIAL_PROVIDERS,
	SOCIAL_SIGNUP_ROUTE,
	SocialProvider,
	socialStartPath,
} from '../../../../shared/social_auth';

export type SocialStartMode = 'login' | 'link';

export const SOCIAL_PROVIDER_NAME: Record<SocialProvider, string> = {
	google: 'Google',
	apple: 'Apple',
};

/**
 * Error codes with their own text, lower case. The web callback's own codes come
 * first; the rest are the server's `extensions.socialCode` values (the callback
 * passes those through too). Anything else reads as `failed`.
 */
export const SOCIAL_ERROR_CODES = [
	'access_denied',
	'state_mismatch',
	'not_logged_in',
	'failed',
	'session_expired',
	'rate_limited',
	'social_login_disabled',
	'provider_not_configured',
	'invalid_token',
	'identity_linked_elsewhere',
	'provider_already_linked',
	'email_already_registered',
	'email_missing',
	'apple_exchange_failed',
	'last_sign_in_method',
	'email_not_verified',
] as const;

export type SocialErrorCode = (typeof SOCIAL_ERROR_CODES)[number];

/** The unlink refusal that sends the member to set a password first. */
export const SOCIAL_LAST_METHOD_CODE: SocialErrorCode = 'last_sign_in_method';

/** Translation key of a code. The server names the same keys in `extensions.i18nKey`. */
export function socialErrorKey(code: SocialErrorCode): string {
	return code === 'session_expired' ? 'social_login.session_expired' : `social_login.errors.${code}`;
}

export function isSocialProvider(value: string | null | undefined): value is SocialProvider {
	return !!value && (SOCIAL_PROVIDERS as string[]).includes(value);
}

/**
 * The buttons show unless the switch is off (admins always), and only where the provider can run.
 * An unknown switch counts as on: the app has no config on its first frame, and the buttons used
 * to drop in a moment later. The server refuses the sign-in itself while the switch is off.
 */
export function socialLoginVisible(
	enabled: boolean | null | undefined,
	isAdmin: boolean,
	available: boolean
): boolean {
	return available && (enabled !== false || isAdmin);
}

/** Web only: the server route that starts the provider's redirect flow. `redirect` is a same-origin path. */
export function socialStartUrl(provider: SocialProvider, mode: SocialStartMode, redirect: string): string {
	const params = new URLSearchParams({redirect, mode});
	return `${socialStartPath(provider)}?${params.toString()}`;
}

/**
 * The completion screen's address. Name and email stay out of it on purpose: they would
 * land in edge logs and browser history, and the server reads them from the pending token.
 */
export function socialSignupUrl(
	provider: SocialProvider,
	suggestedUsername: string | null | undefined,
	isPrivateRelay: boolean | null | undefined
): string {
	const params = new URLSearchParams({provider});
	if (suggestedUsername) params.set('username', suggestedUsername);
	if (isPrivateRelay) params.set('relay', '1');
	return `${SOCIAL_SIGNUP_ROUTE}?${params.toString()}`;
}

export interface SocialSignupParams {
	provider: SocialProvider;
	username: string;
	isPrivateRelay: boolean;
}

export function readSocialSignupParams(search: string): SocialSignupParams | null {
	const params = new URLSearchParams(search);
	const provider = params.get('provider');
	if (!isSocialProvider(provider)) return null;
	return {
		provider,
		username: params.get('username') || '',
		isPrivateRelay: params.get('relay') === '1',
	};
}

export function normalizeSocialErrorCode(code: string | null | undefined): SocialErrorCode {
	const lower = (code || '').toLowerCase();
	return (SOCIAL_ERROR_CODES as readonly string[]).includes(lower) ? (lower as SocialErrorCode) : 'failed';
}

/** A web callback's error redirect (`?social_error=<code>&provider=<p>`), or null. */
export function readSocialErrorParams(search: string): {code: SocialErrorCode; provider: SocialProvider | null} | null {
	const params = new URLSearchParams(search);
	const raw = params.get(SOCIAL_ERROR_PARAM);
	if (!raw) return null;
	const provider = params.get('provider');
	return {code: normalizeSocialErrorCode(raw), provider: isSocialProvider(provider) ? provider : null};
}

/**
 * The code behind a failed GraphQL call: `extensions.socialCode` from the social
 * resolvers, `RATE_LIMITED` from the limiter, the session key for an expired pending token.
 */
export function socialErrorCodeFromGql(error: any): SocialErrorCode {
	const ext = error?.graphQLErrors?.[0]?.extensions;
	if (typeof ext?.socialCode === 'string') return normalizeSocialErrorCode(ext.socialCode);
	if (ext?.code === 'RATE_LIMITED') return 'rate_limited';
	if (ext?.i18nKey === 'social_login.session_expired') return 'session_expired';
	return 'failed';
}
