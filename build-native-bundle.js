/*
 * Assembles the self-contained web root for the native apps (Faz 2 local bundle).
 *
 * Output: native-bundle/
 *   index.html          (generated below — client-only boot shell)
 *   dist/               (app.min.js/css, the three worker bundles, solve-reel.js and locales/, copied from ./dist)
 *   public/             (runtime assets, copied from ./public minus exclusions)
 *
 * The directory layout mirrors the live site's URL structure on purpose: hardcoded
 * absolute paths in the client (/dist/scramble-worker.js, /public/trainer/*.json,
 * /public/fonts|images|audio/*, resourceUri('/public')) resolve against the local
 * origin without any code changes.
 *
 * Used as `webDir` by capacitor.config.ts (baked into APK/IPA via `cap sync`) and
 * zipped by the deploy pipeline as the OTA bundle (see /api/ota/latest).
 *
 * Run AFTER `yarn build`: node build-native-bundle.js
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'native-bundle');
const DIST = path.join(ROOT, 'dist');
const PUBLIC = path.join(ROOT, 'public');

const version = process.env.RELEASE_NAME || Date.now().toString();

// Everything the app can fetch at runtime must ship; everything site-only stays out.
// welcome/ (landing imagery and films) is intentionally excluded: the client resolves
// it remotely in the local shell (client/util/api-base.ts landingAsset), and so is pro/
// (the Pro page's feature clips). uploads/ is server-side user content, never bundled.
const PUBLIC_EXCLUDES = new Set([
	'uploads',
	'welcome',
	'pro',
	'.well-known',
	'sw.js',
	'index.html',
	'error.html',
	'robots.txt',
	'llms.txt',
	'google63ac6a88a4ff5ea8.html',
]);

// Only the build outputs — never stale artifacts like dist/offline-bundle or the
// hand-authored dist/index.html.
const DIST_FILES = [
	'app.min.js',
	'app.min.css',
	'scramble-worker.js',
	'cross-solver-worker.js',
	'solve-reel.js',
];

function copyDir(src, dest, excludes) {
	fs.mkdirSync(dest, {recursive: true});
	for (const entry of fs.readdirSync(src, {withFileTypes: true})) {
		if (excludes && excludes.has(entry.name)) continue;
		const srcPath = path.join(src, entry.name);
		const destPath = path.join(dest, entry.name);
		if (entry.isDirectory()) {
			copyDir(srcPath, destPath, null);
		} else {
			fs.copyFileSync(srcPath, destPath);
		}
	}
}

// The shell replicates the boot-critical parts of server/html_template.ts:
// theme pre-paint script, viewport, app css/js with cache-busting, cubing icons,
// empty __STORE__ (client boots from local DB + cached identity) and
// __ASSET_VERSION__ for the worker managers. Google Fonts degrade gracefully offline.
//
// The native splash is hidden from the first lines of the body, not when the app has
// booted. While the splash plugin holds it, the activity window never draws, so it has
// no input focus: a tap during a slow boot (weak phones take seconds to parse the bundle)
// ends in a Play "Input dispatching timed out (No focused window)" ANR. #boot-cover is
// LoadingCover's markup, and stays the launch screen until the app opens (LoadingCover.tsx); the client entry
// (client/components/App.tsx) removes it when the first page has no LoadingCover. It sits outside #app,
// which must stay empty for createRoot. Before this, the splash was hidden only by the
// App layout, so on /welcome (every signed-out start) it stayed up for the whole
// launchShowDuration.
//
// The boot spin waits out the native splash fade (animation-delay = launchFadeOutDuration
// in capacitor.config.ts): the native splash (Android and iOS) shows the same logo standing still, so a
// spin from the first frame would cross-fade a still and a turning logo.
//
// iOS hides the splash only once the boot cover's logo is decoded and drawn (two frames).
// WKWebView draws the page much later than the hide call lands, so the splash faded into an
// empty background and the logo popped back: a blink on every launch. iOS has no ANR to
// avoid, and the plugin's own 10 s auto-hide still caps it. The spin restarts at the hide so
// its delay again covers the fade.
//
// The cube (shared/boot_cube.ts) replaces the spinning logo once it plays. On iOS it is held until
// the same moment, or its first turns would run unseen behind the splash. The logo then stands
// still until the splash has faded (data-still): the splash is the same logo standing still, and
// one already moving below it showed a double outline. Android's fade is launchFadeOutDuration
// (300 ms, native config) and has run for about 100 ms when the cube is ready.
//
// Running the bundle blocks the page's thread for about a second. The cube cannot be put on screen
// on a blocked thread (once there it moves by itself). So the bundle is loaded at once (preload)
// but runs when the cube is on screen, or after BOOT_CUBE_WAIT_MS if it is not by then.
const BOOT_CUBE_WAIT_MS = 250;
const IOS_SPLASH_FADE_MS = 150;
const ANDROID_STILL_MS = 200;
const BOOT_CUBE_JS = esbuild.buildSync({
	entryPoints: [path.join(ROOT, 'shared', 'boot_cube.ts')],
	bundle: true,
	minify: true,
	format: 'iife',
	globalName: 'zktBootCube',
	write: false,
}).outputFiles[0].text.trim();

const INDEX_HTML = `<!DOCTYPE html>
<html lang="tr" translate="no">
	<head>
		<meta charset="UTF-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover, interactive-widget=overlays-content">
		<meta name="theme-color" content="#0F142B">
		<title>ZKT Timer</title>
		<script>try{var _t=JSON.parse(localStorage.getItem('zkt_theme')),_p=location.pathname.split('/')[1];if(_t&&['login','signup','wca-signup','zkt-signup','social-signup','welcome','links'].indexOf(_p)<0){var _h=document.documentElement,_s=_h.style;if(_t.bg)_s.setProperty('--background-color',_t.bg);if(_t.mod)_s.setProperty('--module-color',_t.mod);if(_t.btn)_s.setProperty('--button-color',_t.btn);if(_t.txt)_s.setProperty('--text-color',_t.txt);if(_t.pri)_s.setProperty('--primary-color',_t.pri);if(_t.sec)_s.setProperty('--secondary-color',_t.sec);_h.classList.add(_t.light?'theme-light':'theme-dark');}}catch(e){}</script>
		<link rel="stylesheet" href="/dist/app.min.css?v=${version}">
		<link rel="stylesheet" href="/public/cubing-icons/cubing-icons.css">
		<link rel="icon" type="image/png" href="/public/images/zkt-logo.png?v=2">
		<link rel="preload" as="script" href="/dist/app.min.js?v=${version}">
		<style>body{margin:0;background:#12141C}#app{min-height:100vh}</style>
	</head>
	<body>
		<div id="boot-cover" class="zt-loading-cover" aria-hidden="true"><span class="zt-boot-cube"></span><span class="zt-logo spin" style="width:8rem;height:8rem;animation-delay:300ms"><img class="zt-logo__img zt-logo__img--dark" src="/public/images/zkt-logo.png?v=2" alt=""><img class="zt-logo__img zt-logo__img--light" src="/public/images/zkt-logo-white.png?v=2" alt=""></span></div>
		<script>try{(function(C){if(C.getPlatform()!=='ios'){C.nativePromise('SplashScreen','hide',{}).catch(function(){});return}var i=[].slice.call(document.querySelectorAll('#boot-cover img'));Promise.all(i.map(function(m){return m.decode().catch(function(){})})).then(function(){requestAnimationFrame(function(){requestAnimationFrame(function(){[].forEach.call(document.querySelectorAll('.zt-loading-cover .spin'),function(s){s.getAnimations().forEach(function(a){a.startTime=document.timeline.currentTime})});C.nativePromise('SplashScreen','hide',{fadeOutDuration:${IOS_SPLASH_FADE_MS}}).catch(function(){});var c=document.querySelector('#boot-cover .zt-boot-cube');c.removeAttribute('data-hold');c.dispatchEvent(new Event('release'))})})})})(window.Capacitor)}catch(e){}</script>
		<div id="app"></div>
	</body>
	<script type="text/javascript">
		window.__STORE__ = "{}";
		window.__ASSET_VERSION__ = ${JSON.stringify(version)};
	</script>
	<script>(function(){var started=false;function run(){if(started)return;started=true;var s=document.createElement('script');s.src='/dist/app.min.js?v=${version}';document.body.appendChild(s)}setTimeout(run,${BOOT_CUBE_WAIT_MS});try{${BOOT_CUBE_JS}var c=document.querySelector('#boot-cover .zt-boot-cube'),C=window.Capacitor;if(C){var ios=C.getPlatform()==='ios';c.setAttribute('data-still',ios?${IOS_SPLASH_FADE_MS}:${ANDROID_STILL_MS});if(ios)c.setAttribute('data-hold','')}zktBootCube.startBootCube(c,run)}catch(e){}})()</script>
</html>
`;

// Fresh output every run — a stale native-bundle must never leak old assets into
// the binary or the OTA zip.
fs.rmSync(OUT, {recursive: true, force: true});
fs.mkdirSync(OUT, {recursive: true});

const distOut = path.join(OUT, 'dist');
fs.mkdirSync(distOut, {recursive: true});
let missing = [];
for (const file of DIST_FILES) {
	const src = path.join(DIST, file);
	if (!fs.existsSync(src)) {
		missing.push(file);
		continue;
	}
	fs.copyFileSync(src, path.join(distOut, file));
}
// Language files fetched on demand (client/i18n/i18n.ts); the app must have them offline.
if (fs.existsSync(path.join(DIST, 'locales'))) {
	copyDir(path.join(DIST, 'locales'), path.join(distOut, 'locales'), null);
} else {
	missing.push('locales/');
}
if (missing.length) {
	console.error('[native-bundle] Missing build outputs (run `yarn build` first):', missing.join(', '));
	process.exit(1);
}

copyDir(PUBLIC, path.join(OUT, 'public'), PUBLIC_EXCLUDES);
fs.writeFileSync(path.join(OUT, 'index.html'), INDEX_HTML);

const sizeMb = (dir) => {
	let total = 0;
	const walk = (d) => {
		for (const e of fs.readdirSync(d, {withFileTypes: true})) {
			const p = path.join(d, e.name);
			if (e.isDirectory()) walk(p);
			else total += fs.statSync(p).size;
		}
	};
	walk(dir);
	return (total / 1024 / 1024).toFixed(1);
};

console.info(`[native-bundle] OK — version=${version}, size=${sizeMb(OUT)} MB → ${OUT}`);
