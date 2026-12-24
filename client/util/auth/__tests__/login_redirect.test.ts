// Signing in with ZKT, WCA, Apple or Google always ended on the timer: someone who opened a
// competition or a judge's QR signed out lost it (found 2026-12-24). The page is now kept in
// sessionStorage while the provider has the browser, and only a path of this site may be kept.

jest.mock('../../platform', () => ({ isNative: () => false }));

import { getRedirectLink, loginLinkFromHere, storeLoginRedirect, takeLoginRedirect, withRedirect } from '../login';

const ORIGIN = 'https://zktimer.app';
const KEY = 'zkt_login_redirect';
let store: Map<string, string>;

function openPage(path: string) {
	const url = new URL(path, ORIGIN);
	(global as any).window = {
		location: { origin: ORIGIN, href: url.href, pathname: url.pathname, search: url.search },
	};
}

beforeEach(() => {
	store = new Map();
	(global as any).sessionStorage = {
		getItem: (k: string) => store.get(k) ?? null,
		setItem: (k: string, v: string) => void store.set(k, v),
		removeItem: (k: string) => void store.delete(k),
	};
	openPage('/competitions/zkt-a');
});

afterEach(() => {
	delete (global as any).window;
	delete (global as any).sessionStorage;
});

const OUTSIDE = [
	'//evil.com',
	'https://evil.com/a',
	'/\\evil.com',
	'\\\\evil.com',
	'/.//evil.com',
	'/a/..//evil.com',
	'javascript:alert(1)',
];

describe('the page kept across a provider sign-in', () => {
	it('comes back once, query and all', () => {
		storeLoginRedirect('/judge/approve?t=aB-9_%2Fx');
		expect(takeLoginRedirect()).toBe('/judge/approve?t=aB-9_%2Fx');
		expect(takeLoginRedirect()).toBe('/');
	});

	it('is the timer when nothing was kept', () => {
		expect(takeLoginRedirect()).toBe('/');
	});

	it.each(OUTSIDE)('never keeps %s', (target) => {
		storeLoginRedirect(target);
		expect(store.size).toBe(0);
		expect(takeLoginRedirect()).toBe('/');
	});

	it.each(OUTSIDE)('never follows %s found in the storage', (target) => {
		store.set(KEY, target);
		expect(takeLoginRedirect()).toBe('/');
		expect(store.size).toBe(0);
	});

	it('takes the ?redirect= of the login page when the button names no page', () => {
		openPage(`/login?redirect=${encodeURIComponent('/competitions/zkt-a?tab=live')}`);
		storeLoginRedirect();
		expect(takeLoginRedirect()).toBe('/competitions/zkt-a?tab=live');
	});

	it('drops the page of an earlier attempt when this one has none', () => {
		storeLoginRedirect('/competitions/zkt-a');
		openPage('/login');
		storeLoginRedirect();
		expect(store.size).toBe(0);
		expect(takeLoginRedirect()).toBe('/');
	});

	// An expired session on one of these pages arrives as /login?redirect=<that page>.
	it.each(['/login', '/signup?redirect=%2Fstats', '/oauth/zkt/login', '/zkt-signup', '/forgot', '/force-log-out'])(
		'does not come back to %s',
		(target) => {
			storeLoginRedirect(target);
			expect(takeLoginRedirect()).toBe('/');
		}
	);

	it('still signs in when the storage is closed', () => {
		(global as any).sessionStorage = {
			getItem: () => { throw new Error('denied'); },
			setItem: () => { throw new Error('denied'); },
			removeItem: () => { throw new Error('denied'); },
		};
		expect(() => storeLoginRedirect('/competitions')).not.toThrow();
		expect(takeLoginRedirect()).toBe('/');
	});
});

describe('links to the sign-in pages', () => {
	/** Where a sign-in started from this link ends. */
	const landsOn = (link: string) => {
		openPage(link);
		return getRedirectLink();
	};

	it('an expired session comes back with the query: the QR token, the day', () => {
		for (const page of ['/judge/approve?t=aB-9_.x', '/competitions/zkt-a/wca-live/333/1?day=2']) {
			openPage(page);
			expect(landsOn(loginLinkFromHere())).toBe(page);
		}
	});

	it('an expired session on a sign-in page keeps the page meant before it, never itself', () => {
		openPage('/oauth/zkt/login?code=secret&state=s');
		expect(loginLinkFromHere()).toBe('/login');
		openPage('/login');
		expect(loginLinkFromHere()).toBe('/login');
		openPage(`/login?redirect=${encodeURIComponent('/judge/approve?t=x')}`);
		expect(landsOn(loginLinkFromHere())).toBe('/judge/approve?t=x');
	});

	it('adds a page to a link that already has a query, and nothing when there is none', () => {
		expect(landsOn(withRedirect('/verify-email?email=a%40b.c', '/judge/approve?t=x'))).toBe('/judge/approve?t=x');
		expect(withRedirect('/verify-email?email=a%40b.c', '/')).toBe('/verify-email?email=a%40b.c');
		expect(withRedirect('/signup', '/login')).toBe('/signup');
	});
});

describe('getRedirectLink', () => {
	it.each(OUTSIDE)('sends %s to the timer', (target) => {
		openPage(`/login?redirect=${encodeURIComponent(target)}`);
		expect(getRedirectLink()).toBe('/');
	});

	it('follows a path and an address of this site', () => {
		openPage(`/login?redirect=${encodeURIComponent('/stats#a')}`);
		expect(getRedirectLink()).toBe('/stats#a');
		openPage(`/login?redirect=${encodeURIComponent(encodeURIComponent(`${ORIGIN}/judge/approve?t=x`))}`);
		expect(getRedirectLink()).toBe('/judge/approve?t=x');
	});
});
