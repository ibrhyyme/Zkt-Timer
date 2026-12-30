// OTA per-file manifest (build-ota-zip.js). Capgo reuses a file only when file_hash is
// the SHA-256 of the file as it lands on the device, and it strips `.br` from
// file_name before writing, so a wrong hash or path costs a re-download or a failed
// update on every phone.
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import AdmZip from 'adm-zip';
import {buildFileManifest, writeBundleZip} from '../../build-ota-zip';

const sha256 = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

describe('buildFileManifest', () => {
	let tmp: string;
	let bundle: string;
	let filesDir: string;

	const write = (rel: string, data: Buffer | string) => {
		const abs = path.join(bundle, rel);
		fs.mkdirSync(path.dirname(abs), {recursive: true});
		fs.writeFileSync(abs, data);
	};

	beforeEach(() => {
		tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-manifest-'));
		bundle = path.join(tmp, 'bundle');
		filesDir = path.join(tmp, 'out', 'files');
		write('index.html', '<html>' + 'x'.repeat(2000) + '</html>');
		write('dist/locales/tr.json', JSON.stringify({hello: 'merhaba'.repeat(300)}));
		write('public/images/a.png', crypto.randomBytes(512)); // incompressible
		write('public/images/a-copy.png', fs.readFileSync(path.join(bundle, 'public/images/a.png')));
	});

	afterEach(() => {
		fs.rmSync(tmp, {recursive: true, force: true});
	});

	it('lists every file with a forward-slash path relative to the bundle root', async () => {
		const names = (await buildFileManifest(bundle, filesDir)).map((e) => e.file_name.replace(/\.br$/, ''));
		expect(names.sort()).toEqual(['dist/locales/tr.json', 'index.html', 'public/images/a-copy.png', 'public/images/a.png']);
	});

	it('hashes the original bytes and serves a copy that restores them', async () => {
		for (const entry of await buildFileManifest(bundle, filesDir)) {
			const original = fs.readFileSync(path.join(bundle, entry.file_name.replace(/\.br$/, '')));
			const served = fs.readFileSync(path.join(filesDir, '..', entry.file));
			const restored = entry.file_name.endsWith('.br') ? zlib.brotliDecompressSync(served) : served;
			expect(entry.file_hash).toBe(sha256(original));
			expect(entry.file_hash).toMatch(/^[0-9a-f]{64}$/);
			expect(restored.equals(original)).toBe(true);
		}
	});

	it('brotli-compresses only when it makes the file smaller', async () => {
		const byName = Object.fromEntries((await buildFileManifest(bundle, filesDir)).map((e) => [e.file_name, e]));
		expect(byName['index.html.br']).toBeDefined();
		expect(byName['public/images/a.png']).toBeDefined();
		expect(byName['public/images/a.png'].file).toBe(`files/${byName['public/images/a.png'].file_hash}`);
	});

	it('names served files by content, so identical files share one download', async () => {
		const entries = await buildFileManifest(bundle, filesDir);
		const a = entries.find((e) => e.file_name === 'public/images/a.png');
		const copy = entries.find((e) => e.file_name === 'public/images/a-copy.png');
		expect(a.file).toBe(copy.file);
		expect(fs.readdirSync(filesDir)).toHaveLength(3);
	});
});

// The plugin hashes the downloaded zip and compares it with `checksum` as a plain string, so
// anything but the lowercase hex SHA-256 of the served bytes makes every phone refuse the zip.
describe('writeBundleZip', () => {
	it('returns the checksum of the written zip, with index.html at its root', () => {
		const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-zip-'));
		try {
			const bundle = path.join(tmp, 'bundle');
			const zipPath = path.join(tmp, 'bundle.zip');
			fs.mkdirSync(path.join(bundle, 'dist'), {recursive: true});
			fs.writeFileSync(path.join(bundle, 'index.html'), '<html></html>');
			fs.writeFileSync(path.join(bundle, 'dist', 'app.min.js'), 'x'.repeat(5000));

			const checksum = writeBundleZip(bundle, zipPath);

			expect(checksum).toMatch(/^[0-9a-f]{64}$/);
			expect(checksum).toBe(sha256(fs.readFileSync(zipPath)));
			expect(new AdmZip(zipPath).getEntries().map((e) => e.entryName)).toContain('index.html');
		} finally {
			fs.rmSync(tmp, {recursive: true, force: true});
		}
	});
});
