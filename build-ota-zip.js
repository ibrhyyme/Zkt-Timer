/*
 * Packages native-bundle/ into an OTA artifact for the self-hosted Capgo updater.
 *
 * Outputs (under dist/ota/, shipped into the runtime image with the rest of dist/):
 *   bundle-<semver>.zip   index.html at the zip root (Capgo requirement)
 *   files/<sha256>[.br]   every bundle file once, named by the SHA-256 of its content,
 *                         brotli-compressed when that makes it smaller
 *   latest.json           { version, file, checksum, manifest, release, min_native, built_at }
 *
 * /api/ota/latest (server/app.ts) reads latest.json and answers the plugin's
 * update-check POST with both the zip `url` and the per-file `manifest`. Capgo
 * (6.50.1 and 8.51.14, every version a store build shipped) takes the manifest when
 * present and downloads only the files whose hash it does not already hold (APK/IPA
 * builtin assets, or its capgo_downloads cache, which earlier zip downloads also
 * fill). Manifest file_hash is the SHA-256 of the UNCOMPRESSED file: the plugin
 * strips `.br` from file_name, decompresses, then checks the hash.
 *
 * `checksum` is the SHA-256 of the zip, lowercase hex (iOS and Android both compare it
 * case-sensitively). The plugin reads it only when the answer has no manifest;
 * 8.54.2 refuses a zip without one (8.51.14 did not).
 *
 * The semver is 1.0.<epoch-seconds>: Capgo requires semver and
 * the epoch patch keeps it monotonically increasing across deploys. The underlying
 * git RELEASE_NAME is recorded as `release` for traceability.
 *
 * min_native: the lowest NATIVE app version whose plugin set is compatible with
 * this web bundle. BUMP THIS whenever a web change starts depending on a native
 * plugin/API that older binaries don't ship — otherwise old apps OTA into a bundle
 * that calls plugins they don't have.
 *
 * ...but it CANNOT gate a single platform, so do not reach for it when adding one
 * plugin. The value is compared against the native app version, and the two
 * platforms live in disjoint number spaces: Android versionName is 1.6.x while
 * iOS CFBundleShortVersionString is 2.0.x. Raising it to 1.6.2 lets every iOS
 * binary through (2 > 1); raising it to 2.0.18 cuts EVERY Android device off from
 * all future bundles. For a new plugin, make the web layer degrade at runtime
 * instead: probe for the plugin and fall back when it is absent. See
 * client/util/native-calendar.ts and client/util/slam-stop/plugin.ts.
 *
 * Run AFTER build-native-bundle.js: node build-ota-zip.js
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const {promisify} = require('util');
const AdmZip = require('adm-zip');

const ROOT = __dirname;
const BUNDLE = path.join(ROOT, 'native-bundle');
const OUT_DIR = path.join(ROOT, 'dist', 'ota');
const FILES_SUBDIR = 'files';
// The async call runs on libuv's thread pool, so files compress in parallel (same bytes as the sync one).
const brotliCompress = promisify(zlib.brotliCompress);

function listFiles(dir) {
	return fs
		.readdirSync(dir, {withFileTypes: true})
		.flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/**
 * Writes each file of bundleDir once into filesDir, named by its content hash, and
 * returns the manifest entries: file_name is the bundle-relative path ('/'-separated,
 * plus '.br' when the served copy is brotli), file_hash the lowercase hex SHA-256 of
 * the original bytes, file the served name relative to dist/ota/.
 */
async function buildFileManifest(bundleDir, filesDir) {
	fs.mkdirSync(filesDir, {recursive: true});
	const rels = listFiles(bundleDir)
		.map((abs) => path.relative(bundleDir, abs).split(path.sep).join('/'))
		.sort();
	return Promise.all(
		rels.map(async (rel) => {
			const raw = fs.readFileSync(path.join(bundleDir, rel));
			const hash = crypto.createHash('sha256').update(raw).digest('hex');
			const br = await brotliCompress(raw, {
				params: {
					[zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
					[zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
				},
			});
			const useBr = br.length < raw.length;
			const served = useBr ? `${hash}.br` : hash;
			fs.writeFileSync(path.join(filesDir, served), useBr ? br : raw);
			return {
				file_name: useBr ? `${rel}.br` : rel,
				file_hash: hash,
				file: `${FILES_SUBDIR}/${served}`,
				size: useBr ? br.length : raw.length,
			};
		})
	);
}

/** Zips bundleDir with index.html at the zip root and returns the zip's lowercase hex SHA-256. */
function writeBundleZip(bundleDir, zipPath) {
	const zip = new AdmZip();
	zip.addLocalFolder(bundleDir);
	zip.writeZip(zipPath);
	return crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
}

async function main() {
	require('dotenv').config();

	// First native version that ships the local-bundle architecture (Capgo plugin,
	// Preferences, zkttimer:// scheme). Bundles must never be offered below this.
	const MIN_NATIVE_VERSION = process.env.OTA_MIN_NATIVE_VERSION || '1.6.0';

	if (!fs.existsSync(path.join(BUNDLE, 'index.html'))) {
		console.error('[ota-zip] native-bundle/index.html missing — run build-native-bundle.js first');
		process.exit(1);
	}

	const version = `1.0.${Math.floor(Date.now() / 1000)}`;
	const release = process.env.RELEASE_NAME || 'dev';
	const fileName = `bundle-${version}.zip`;

	fs.rmSync(OUT_DIR, {recursive: true, force: true});
	fs.mkdirSync(OUT_DIR, {recursive: true});

	const checksum = writeBundleZip(BUNDLE, path.join(OUT_DIR, fileName));

	const files = await buildFileManifest(BUNDLE, path.join(OUT_DIR, FILES_SUBDIR));

	const latest = {
		version,
		file: fileName,
		checksum,
		manifest: files.map(({file_name, file_hash, file}) => ({file_name, file_hash, file})),
		release,
		min_native: MIN_NATIVE_VERSION,
		built_at: new Date().toISOString(),
	};
	fs.writeFileSync(path.join(OUT_DIR, 'latest.json'), JSON.stringify(latest, null, '\t'));

	const sizeMb = (fs.statSync(path.join(OUT_DIR, fileName)).size / 1024 / 1024).toFixed(1);
	const filesMb = (files.reduce((sum, f) => sum + f.size, 0) / 1024 / 1024).toFixed(1);
	console.info(
		`[ota-zip] OK — ${fileName} (${sizeMb} MB), ${files.length} files (${filesMb} MB served), release=${release}, min_native=${MIN_NATIVE_VERSION}`
	);
}

if (require.main === module) {
	main();
}

module.exports = {buildFileManifest, writeBundleZip};
