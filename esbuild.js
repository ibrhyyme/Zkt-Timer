require('dotenv').config();
const postCssPlugin = require('esbuild-style-plugin');
const {sassPlugin} = require('esbuild-sass-plugin');

const nodeEnv = process.env.NODE_ENV || 'development';
const deploying = process.env.DEPLOYING;
const releaseName = process.env.RELEASE_NAME || '1.0';
const deploymentId = process.env.DEPLOYMENT_ID || 'app';
const resourceBaseUri = process.env.RESOURCES_BASE_URI || '/public';

const dev = nodeEnv === 'development';

let watch = {
	onRebuild(error, result) {
		if (error) {
			console.error('watch build failed:', error);
		}
	},
};

if (deploying) {
	watch = false;
}

// Language files: every language but the bundled English fallback is fetched on demand
// from dist/locales/<lang>.json (client/i18n/i18n.ts). Minified copies, written at start;
// like the bundle in watch mode, a translation edit needs a dev restart.
{
	const fs = require('fs');
	const path = require('path');
	const localesDir = path.join(__dirname, 'client/i18n/locales');
	const outDir = path.join(__dirname, 'dist/locales');
	fs.rmSync(outDir, {recursive: true, force: true});
	fs.mkdirSync(outDir, {recursive: true});
	for (const lang of fs.readdirSync(localesDir)) {
		const file = path.join(localesDir, lang, 'translation.json');
		if (lang === 'en' || !fs.existsSync(file)) continue;
		fs.writeFileSync(path.join(outDir, `${lang}.json`), JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf-8'))));
	}
}

// Scramble Generator Web Worker (cstimer random-state solvers)
require('esbuild').build({
	entryPoints: ['client/util/scramble-worker-entry.ts'],
	outfile: 'dist/scramble-worker.js',
	bundle: true,
	logLevel: 'error',
	minify: !dev,
	resolveExtensions: ['.ts', '.js'],
	format: 'iife',
	loader: {'.js': 'jsx'},
	watch,
}).catch((err) => {
	console.error('Scramble worker build failed:', err);
});

// Cross/EOLine/Roux1/gSolver Web Worker (ported from cstimer IDA*)
require('esbuild').build({
	entryPoints: ['client/util/cross-solver/worker-entry.ts'],
	outfile: 'dist/cross-solver-worker.js',
	bundle: true,
	logLevel: 'error',
	minify: !dev,
	resolveExtensions: ['.ts', '.js'],
	format: 'iife',
	loader: {'.js': 'jsx'},
	watch,
}).catch((err) => {
	console.error('Cross solver worker build failed:', err);
});

// Video composer, loaded only when a solve video is made (keeps mediabunny out of the main bundle)
require('esbuild').build({
	entryPoints: ['client/util/solve-reel/compose-entry.ts'],
	outfile: 'dist/solve-reel.js',
	bundle: true,
	logLevel: 'error',
	minify: !dev,
	resolveExtensions: ['.ts', '.js'],
	format: 'iife',
	watch,
}).catch((err) => {
	console.error('Solve reel build failed:', err);
});

// Kamera Timer clips: writes each solve's mp4 off the page (desktop browsers only, not in the native bundle)
require('esbuild').build({
	entryPoints: ['client/util/camera-timer/clip/worker-entry.ts'],
	outfile: 'dist/camera-clip-worker.js',
	bundle: true,
	logLevel: 'error',
	minify: !dev,
	resolveExtensions: ['.ts', '.js'],
	format: 'iife',
	watch,
}).catch((err) => {
	console.error('Camera clip worker build failed:', err);
});

require('esbuild')
	.build({
		entryPoints: ['client/components/App.tsx'],
		outfile: `dist/${deploymentId}.min.js`,
		bundle: true,
		logLevel: 'error',
		minify: !dev,
		// Modern browsers - less polyfill, smaller bundle for Core Web Vitals
		target: dev ? 'esnext' : ['es2020', 'chrome90', 'firefox88', 'safari14', 'edge90'],
		treeShaking: true,
		legalComments: 'none',
		// Production: a map for the crash reporter, without the sources and without the
		// sourceMappingURL comment. It is moved out of dist/ below (dist/ is public and goes
		// into the native bundle and the OTA zip); server/util/client_crash/source_map.ts reads it.
		sourcemap: dev ? false : 'external',
		sourcesContent: false,
		resolveExtensions: ['.tsx', '.ts', '.jsx', '.js'],
		define: {
			'process.env.RESOURCES_BASE_URI': JSON.stringify(resourceBaseUri),
			'process.env.RELEASE_NAME': JSON.stringify(releaseName),
			'process.env.ENV': JSON.stringify(nodeEnv),
			'process.env.NODE_ENV': JSON.stringify(nodeEnv),
			'process.env.BASE_URI': JSON.stringify(process.env.BASE_URI || 'http://localhost:3000'),
			'process.env.PRO_ENABLED': JSON.stringify(process.env.PRO_ENABLED || 'false'),
			'process.env.FIREBASE_WEB_API_KEY': JSON.stringify(process.env.FIREBASE_WEB_API_KEY || ''),
			'process.env.FIREBASE_PROJECT_ID': JSON.stringify(process.env.FIREBASE_PROJECT_ID || ''),
			'process.env.FIREBASE_MESSAGING_SENDER_ID': JSON.stringify(process.env.FIREBASE_MESSAGING_SENDER_ID || ''),
			'process.env.FIREBASE_APP_ID': JSON.stringify(process.env.FIREBASE_APP_ID || ''),
			'process.env.FIREBASE_VAPID_KEY': JSON.stringify(process.env.FIREBASE_VAPID_KEY || ''),
			'process.env.WCA_CLIENT_ID': JSON.stringify(process.env.WCA_CLIENT_ID || ''),
			// ZKT federation OAuth. Both are read at module scope by
			// shared/integration.ts, so leaving them undefined here does not degrade
			// gracefully — the bundle throws "process is not defined" on load and no
			// page renders at all. The secret is NOT here and must never be.
			'process.env.ZKT_CLIENT_ID': JSON.stringify(process.env.ZKT_CLIENT_ID || 'zkt-timer'),
			'process.env.ZKT_FEDERATION_ORIGIN': JSON.stringify(process.env.ZKT_FEDERATION_ORIGIN || ''),
			// Native local-bundle shell has no SSR-injected globals; RevenueCat public
			// keys are inlined at build time as a fallback (see client/lib/iap.ts).
			'process.env.REVENUECAT_IOS_KEY': JSON.stringify(process.env.REVENUECAT_IOS_KEY || ''),
			'process.env.REVENUECAT_ANDROID_KEY': JSON.stringify(process.env.REVENUECAT_ANDROID_KEY || ''),
			// Google sign-in OAuth client IDs (public, not secrets) for the native
			// plugin (client/util/social-login/). Empty hides the Google and Apple
			// buttons in the app; the web flow is built server-side and ignores them.
			'process.env.GOOGLE_WEB_CLIENT_ID': JSON.stringify(process.env.GOOGLE_WEB_CLIENT_ID || ''),
			'process.env.GOOGLE_IOS_CLIENT_ID': JSON.stringify(process.env.GOOGLE_IOS_CLIENT_ID || ''),
			// KLIPY GIF search. A client key by KLIPY's own design: their terms require
			// search requests to come from the user's device, never through our server,
			// so it ends up in the bundle no matter where it is configured. Empty means
			// the GIF button does not render (client/lib/klipy.ts).
			'process.env.KLIPY_API_KEY': JSON.stringify(process.env.KLIPY_API_KEY || ''),
		},
		pure: !dev ? ['console.log', 'console.warn', 'console.info'] : [],
		loader: {'.js': 'jsx'},
		// Fonts are served straight from public/ at runtime, so the url() in
		// styles/fonts*.scss is a request path and not a file esbuild should bundle.
		// Without this it tries to resolve the path against the source tree and the
		// build fails. The fonts use /public/fonts/... (that path also exists in the
		// native bundle); /fonts/* stays for anything still on the old path.
		external: ['/fonts/*', '/public/fonts/*'],
		plugins: [
			postCssPlugin({
				postcss: {
					plugins: [require('tailwindcss'), require('autoprefixer')],
				},
			}),
		],
		watch,
	})
	.then((result) => {
		if (!dev) moveSourceMapsOutOfDist();
		console.info('Watching...');

		// Clean shutdown - does not leave zombie process
		const cleanup = () => {
			if (result.stop) {
				result.stop();
			}
			process.exit(0);
		};

		process.on('SIGINT', cleanup);
		process.on('SIGTERM', cleanup);
	})
	.catch((err) => {
		console.error('Build failed:', err);
		process.exit(1);
	});

// sourcemaps/ sits next to dist/, outside every public or bundled path. Only the JS map
// is kept (the crash reporter resolves JS frames); the CSS one is dropped.
function moveSourceMapsOutOfDist() {
	const fs = require('fs');
	const path = require('path');
	const mapDir = path.join(__dirname, 'sourcemaps');
	const distDir = path.join(__dirname, 'dist');
	fs.rmSync(mapDir, {recursive: true, force: true});
	fs.mkdirSync(mapDir, {recursive: true});
	for (const file of fs.readdirSync(distDir)) {
		if (!file.endsWith('.map')) continue;
		const from = path.join(distDir, file);
		if (file === `${deploymentId}.min.js.map`) {
			fs.renameSync(from, path.join(mapDir, 'app.min.js.map'));
		} else {
			fs.rmSync(from);
		}
	}
}
