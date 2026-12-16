// What a device without an account did on one day, for the admin analytics page: how many
// solves, which page groups, whether the sign-up screen was opened. The client adds it up
// (client/util/visitor-ping.ts) and sends the day's running total, the server keeps the
// larger of what it has and what arrives, so a repeated request never counts twice.

import {ACTIVITY_CATEGORIES, ActivityCategory, normalizeActivityPath} from './util/activity_path';

export interface VisitorUsage {
	solves: number;
	pages: ActivityCategory[];
	signup: boolean;
}

/** More than anyone times in a day; a bigger number is not a real count. */
export const MAX_DAILY_SOLVES = 5000;

export function emptyVisitorUsage(): VisitorUsage {
	return {solves: 0, pages: [], signup: false};
}

export function isEmptyUsage(u: VisitorUsage): boolean {
	return u.solves === 0 && u.pages.length === 0 && !u.signup;
}

// Sign-in screens are not a page group: /signup is its own flag, the rest say nothing.
const AUTH_PATH = /^\/(signup|login|forgot|verify-email|oauth|wca-signup|zkt-signup|social-signup)(\/|$)/;

export function isSignupPath(pathname: string): boolean {
	return /^\/signup(\/|$)/.test(pathname);
}

/** The usage with one more page opened. The same object when nothing changed. */
export function withPage(u: VisitorUsage, pathname: string): VisitorUsage {
	if (isSignupPath(pathname)) return u.signup ? u : {...u, signup: true};
	if (AUTH_PATH.test(pathname)) return u;
	const page = normalizeActivityPath(pathname);
	return u.pages.includes(page) ? u : {...u, pages: [...u.pages, page].sort()};
}

export function mergeUsage(a: VisitorUsage, b: VisitorUsage): VisitorUsage {
	return {
		solves: a.solves + b.solves,
		pages: [...new Set([...a.pages, ...b.pages])].sort(),
		signup: a.signup || b.signup,
	};
}

/** Reads usage from a request body or from storage; anything unexpected is dropped. */
export function parseVisitorUsage(raw: any): VisitorUsage {
	const solves = Number(raw?.solves);
	const known = ACTIVITY_CATEGORIES as readonly string[];
	const pages: unknown[] = Array.isArray(raw?.pages) ? raw.pages : [];
	return {
		solves: Number.isInteger(solves) && solves > 0 ? Math.min(solves, MAX_DAILY_SOLVES) : 0,
		pages: [...new Set(pages.filter((p): p is ActivityCategory => typeof p === 'string' && known.includes(p)))].sort(),
		signup: raw?.signup === true,
	};
}
