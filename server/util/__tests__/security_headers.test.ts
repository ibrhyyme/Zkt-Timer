import helmet from 'helmet';
import {adPageCspDirectives, CSP_DIRECTIVES, setAdPageHeaders} from '../security_headers';

/** What the live site sent on 2026-12-31, before the ad. Members, the app and every page without the ad keep it. */
const USUAL_POLICY =
	"default-src 'self';script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com https://static.cloudflareinsights.com https://www.youtube.com;script-src-attr 'unsafe-inline';style-src 'self' 'unsafe-inline';font-src 'self' data:;img-src 'self' data: blob: https:;connect-src 'self' https://www.worldcubeassociation.org https://api.revenuecat.com https://static.cloudflareinsights.com https://firebaseinstallations.googleapis.com https://fcmregistrations.googleapis.com https://fcm.googleapis.com https://api.klipy.com wss: ws:;frame-src 'self' https://challenges.cloudflare.com https://www.openstreetmap.org https://www.youtube-nocookie.com;media-src 'self' blob: https:;object-src 'none';worker-src 'self' blob:;upgrade-insecure-requests;base-uri 'self';form-action 'self';frame-ancestors 'self'";

function fakeResponse() {
	const headers: Record<string, unknown> = {};
	const res: any = {
		req: {},
		headers,
		setHeader: (name: string, value: unknown) => {
			headers[name.toLowerCase()] = value;
		},
		removeHeader: (name: string) => {
			delete headers[name.toLowerCase()];
		},
	};
	return res;
}

function policyOf(directives: Record<string, string[]>): string {
	const res = fakeResponse();
	helmet.contentSecurityPolicy({directives})(res.req, res, () => undefined);
	return String(res.headers['content-security-policy']);
}

function directive(policy: string, name: string): string {
	return policy.split(';').find((part) => part.startsWith(`${name} `)) || '';
}

describe('the usual policy', () => {
	it('is the one the site sent before the ad, to the byte', () => {
		expect(policyOf(CSP_DIRECTIVES)).toBe(USUAL_POLICY);
	});
});

describe('the policy of a page with the ad', () => {
	const policy = policyOf(adPageCspDirectives('abc+/=='));

	it('has the lines Google supports', () => {
		expect(directive(policy, 'script-src')).toBe(
			"script-src 'nonce-abc+/==' 'unsafe-inline' 'unsafe-eval' 'strict-dynamic' https: http:"
		);
		expect(directive(policy, 'object-src')).toBe("object-src 'none'");
		expect(directive(policy, 'base-uri')).toBe("base-uri 'none'");
	});

	it('differs from the usual one in four lines only', () => {
		const names = (p: string) => p.split(';').map((part) => part.split(' ')[0]).sort();
		expect(names(policy)).toEqual(names(USUAL_POLICY));

		const usual = USUAL_POLICY.split(';');
		const changed = policy.split(';').filter((part) => !usual.includes(part));
		expect(changed.map((part) => part.split(' ')[0]).sort()).toEqual([
			'base-uri',
			'connect-src',
			'frame-src',
			'script-src',
		]);
	});

	it('replaces the headers already on the response', () => {
		const res = fakeResponse();
		res.setHeader('Content-Security-Policy', USUAL_POLICY);
		res.setHeader('Referrer-Policy', 'no-referrer');
		res.setHeader('Cache-Control', 'public, s-maxage=300');
		setAdPageHeaders(res, 'abc+/==');
		expect(res.headers['content-security-policy']).toBe(policy);
		expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
		expect(res.headers['cache-control']).toBe('private, max-age=60');
	});
});
