/**
 * CI gate: open the client-only shell in native-bundle/ (the same files OTA ships to
 * phones) in headless Chromium and fail when the app does not render.
 *
 * Catches what tsc, Jest and the server health check cannot: a bundle that throws on
 * load ("process is not defined" from a missing esbuild define) or a render crash that
 * unmounts the React root. Both leave #app empty, which is a white page for users.
 *
 *   yarn build && yarn bundle:native && node scripts/smoke-client-render.js
 *
 * Every request off the local origin is aborted, so CI never talks to production and
 * GraphQL calls fail the way they do offline. CHROME_PATH runs a system Chrome (CI and locally).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const {chromium} = require('playwright-core');

const ROOT = path.resolve(__dirname, '..', 'native-bundle');
const ROUTES = ['/', '/timer', '/welcome', '/login', '/trainer', '/stats'];
const RENDER_TIMEOUT_MS = 20000;
// A root that renders and then crashes (an effect throwing) empties #app a moment later.
const SETTLE_MS = 3000;

const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.svg': 'image/svg+xml',
	'.woff2': 'font/woff2',
	'.woff': 'font/woff',
	'.ttf': 'font/ttf',
	'.wasm': 'application/wasm',
	'.webmanifest': 'application/manifest+json',
};

function serve() {
	const server = http.createServer((req, res) => {
		const urlPath = decodeURIComponent(req.url.split('?')[0]);
		const file = path.join(ROOT, urlPath);
		if (!file.startsWith(ROOT)) {
			res.writeHead(403).end();
			return;
		}
		if (fs.existsSync(file) && fs.statSync(file).isFile()) {
			res.writeHead(200, {'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream'});
			fs.createReadStream(file).pipe(res);
			return;
		}
		// SPA fallback for app routes only; API calls and missing assets stay 404.
		if (path.extname(urlPath) || urlPath.startsWith('/api') || urlPath.startsWith('/graphql')) {
			res.writeHead(404).end();
			return;
		}
		res.writeHead(200, {'Content-Type': TYPES['.html']});
		fs.createReadStream(path.join(ROOT, 'index.html')).pipe(res);
	});
	return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const hasContent = () => document.querySelector('#app')?.childElementCount > 0;

async function openRoute(browser, origin, route) {
	const context = await browser.newContext();
	await context.route('**/*', (r) => (r.request().url().startsWith(origin) ? r.continue() : r.abort()));
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (e) => errors.push(e.stack || String(e)));

	await page.goto(origin + route, {waitUntil: 'domcontentloaded'});
	const rendered = await page
		.waitForFunction(hasContent, null, {timeout: RENDER_TIMEOUT_MS})
		.then(() => true, () => false);
	return {route, page, rendered, errors};
}

(async () => {
	if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
		console.error('native-bundle/index.html missing: run `yarn build && yarn bundle:native` first');
		process.exit(1);
	}
	const server = await serve();
	const origin = `http://127.0.0.1:${server.address().port}`;
	const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || undefined});

	// All routes load side by side; the settle wait starts once the slowest one has rendered.
	const opened = await Promise.all(ROUTES.map((route) => openRoute(browser, origin, route)));
	await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

	let failed = false;
	for (const {route, page, rendered: renderedOnce, errors} of opened) {
		const rendered = renderedOnce && (await page.evaluate(hasContent));
		console.log(`${rendered ? 'OK  ' : 'FAIL'} ${route}`);
		for (const e of errors) console.log(`     page error: ${e.split('\n').slice(0, 4).join('\n     ')}`);
		if (!rendered) failed = true;
	}

	await browser.close();
	server.close();
	if (failed) {
		console.error('The client bundle left #app empty (white page). See the page errors above.');
		process.exit(1);
	}
})().catch((e) => {
	console.error(e);
	process.exit(1);
});
