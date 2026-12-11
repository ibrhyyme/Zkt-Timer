// Contract shared by client and server for Google / Apple sign-in.
// Product rules: .claude/skills/security/SKILL.md, "Planned: Google + Apple sign-in".

export type SocialProvider = 'google' | 'apple';

export const SOCIAL_PROVIDERS: SocialProvider[] = ['google', 'apple'];

/** Identity proven by a verified provider ID token. Server-side only value. */
export interface VerifiedSocialIdentity {
	provider: SocialProvider;
	/** Provider's stable user id (`sub` claim). Never the email. */
	subject: string;
	email: string | null;
	emailVerified: boolean;
	/** Apple "Hide my email" relay address (@privaterelay.appleid.com). */
	isPrivateRelay: boolean;
	firstName: string | null;
	lastName: string | null;
}

/** What the native plugin hands the client after a successful provider sign-in. */
export interface NativeSocialCredential {
	provider: SocialProvider;
	idToken: string;
	/** Raw nonce the client generated, when the provider flow supports one. */
	nonce: string | null;
	/** Apple only: authorization code, exchanged server-side for the refresh token. */
	authorizationCode: string | null;
	/** Apple only: name is sent on the first authorization alone. */
	firstName: string | null;
	lastName: string | null;
}

/** Result of a sign-in attempt, same shape for native (GraphQL) and web (redirect) paths. */
export interface SocialSignInResult {
	success: boolean;
	/** True: no account yet, show the completion screen (username + consent). */
	needsUsername: boolean;
	sessionToken?: string | null;
	pendingToken?: string | null;
	suggestedUsername?: string | null;
	firstName?: string | null;
	lastName?: string | null;
	email?: string | null;
	isPrivateRelay?: boolean;
}

/** Web redirect endpoints (server/api/social_oauth.ts). `redirect` is a same-origin path. */
export const socialStartPath = (provider: SocialProvider) => `/api/auth/${provider}/start`;
export const socialCallbackPath = (provider: SocialProvider) => `/api/auth/${provider}/callback`;

/**
 * Web callback error redirect: /login?social_error=<code>&provider=<p>
 * (link mode: /account/linked-accounts?social_error=...). Codes only, never server text in the URL.
 */
export const SOCIAL_ERROR_PARAM = 'social_error';
export const SOCIAL_LINKED_PARAM = 'social_linked';

/** Client route that renders the completion screen (same pattern as /wca-signup, /zkt-signup). */
export const SOCIAL_SIGNUP_ROUTE = '/social-signup';
