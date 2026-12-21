import fs from 'fs';
import path from 'path';

// Tripwire for the address that carries the site's Google ranking. On 2026-12-14 "/" was
// changed to redirect to /timer; on 12-18 Google moved the ranking to /timer and "cube timer"
// fell from page 1 to page 2 (seo-meta skill). If one of these fails, the change moves or
// redirects the ranked address: check Search Console first and get İbrahim's approval.

const root = path.resolve(__dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('ranked root address', () => {
	const routes = read('client/components/layout/Routes.ts');
	const router = read('server/router.tsx');

	it('serves the timer at "/" on the web and 301s /timer to it', () => {
		expect(routes).toContain("route('/', null, App, DefaultTimer");
		expect(routes).toContain("routeRedirect('/timer', '/')");
	});

	it('does not redirect "/" anywhere on the server', () => {
		expect(router).not.toMatch(/routePath === '\/'\s*\)/);
		expect(router).not.toMatch(/redirect\([^)]*['"]\/timer['"]/);
	});

	it('moves /welcome to "/" with a permanent redirect', () => {
		expect(router).toContain("res.redirect(301, mergeRedirectQuery('/', search))");
	});
});
