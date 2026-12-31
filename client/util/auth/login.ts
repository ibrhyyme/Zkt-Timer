import {timerPath} from '../timer_path';
const LOGIN_PATH = '/login';
const SIGN_UP_PATH = '/signup';
const REDIRECT_PARAM_NAME = 'redirect';
const STORED_REDIRECT_KEY = 'zkt_login_redirect';
// Pages of the sign-in itself: coming back to one leaves a signed-in member at a form.
const SIGN_IN_PATH = /^\/(login|signup|forgot|verify-email|(wca|zkt|social)-signup|oauth|force-log-out)(\/|\?|#|$)/;

export function isSignInPath(path: string): boolean {
	return SIGN_IN_PATH.test(path);
}

function getRawURI() {
	if (typeof window === 'undefined') {
		return '';
	}

	return window.location.href;
}

function getLinkHelper(path: string) {
	if (typeof window === 'undefined') {
		return '';
	}

	const urlParams = new URLSearchParams(window.location.search);
	let redirect = urlParams.get(REDIRECT_PARAM_NAME);

	const uri = getRawURI();

	if (!redirect) {
		redirect = encodeURIComponent(uri);
	} else if (redirect.indexOf('/') > -1) {
		redirect = encodeURIComponent(redirect);
	}

	return `${path}?${REDIRECT_PARAM_NAME}=${redirect}`;
}

export function getLoginLink() {
	return getLinkHelper(LOGIN_PATH);
}

export function getSignUpLink() {
	return getLinkHelper(SIGN_UP_PATH);
}

// Open redirect protection: only same-origin paths allowed, null for anything else.
// Blocks cross-origin redirects like "//evil.com" (protocol-relative) and "https://evil.com".
function sameOriginPath(target: string): string | null {
	try {
		// URL constructor parses protocol-relative and absolute URLs
		const url = new URL(target, window.location.origin);
		// "/.//evil.com" is on this origin, but what is left of it is "//evil.com".
		if (url.origin !== window.location.origin || url.pathname.startsWith('//')) {
			return null;
		}
		return url.pathname + url.search + url.hash;
	} catch {
		return null;
	}
}

// Falls back to timer path if nothing can be found.
export function getRedirectLink() {
	if (typeof window === 'undefined') {
		return timerPath();
	}

	const urlParams = new URLSearchParams(window.location.search);
	const redirect = urlParams.get(REDIRECT_PARAM_NAME);

	if (!redirect) {
		return timerPath();
	}

	try {
		return sameOriginPath(decodeURIComponent(redirect)) || timerPath();
	} catch {
		return timerPath();
	}
}

/** `path` with the page to come back to; unchanged when that is the timer or a sign-in page. */
export function withRedirect(path: string, target: string): string {
	if (target === timerPath() || isSignInPath(target)) return path;
	return `${path}${path.includes('?') ? '&' : '?'}${REDIRECT_PARAM_NAME}=${encodeURIComponent(target)}`;
}

/** Login for a session that ended on this page. A sign-in page passes on the page it was opened for. */
export function loginLinkFromHere(): string {
	const here = window.location.pathname + window.location.search;
	return withRedirect(LOGIN_PATH, isSignInPath(here) ? getRedirectLink() : here);
}

/**
 * Keeps the page to come back to while an OAuth provider has the browser. Called by every
 * provider button as the sign-in starts, so a page left by an abandoned attempt never outlives
 * the next one. Without a target the page's own `?redirect=` counts. sessionStorage, like the
 * OAuth state: it is the same tab (or app) that comes back.
 */
export function storeLoginRedirect(target?: string): void {
	const path = sameOriginPath(target || getRedirectLink());
	try {
		if (path && path !== timerPath() && !isSignInPath(path)) {
			sessionStorage.setItem(STORED_REDIRECT_KEY, path);
		} else {
			sessionStorage.removeItem(STORED_REDIRECT_KEY);
		}
	} catch {
		// Storage unavailable: the sign-in ends on the timer.
	}
}

/** The kept page, once; the timer when there is none. */
export function takeLoginRedirect(): string {
	try {
		const stored = sessionStorage.getItem(STORED_REDIRECT_KEY);
		sessionStorage.removeItem(STORED_REDIRECT_KEY);
		return (stored && sameOriginPath(stored)) || timerPath();
	} catch {
		return timerPath();
	}
}
