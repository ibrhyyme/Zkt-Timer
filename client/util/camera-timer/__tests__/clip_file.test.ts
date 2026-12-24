/**
 * The clip writer against a folder made of plain objects: what it leaves on disk, and the
 * frame times inside the mp4 it writes. Reads the boxes itself, so a mediabunny update that
 * changes the times shows here.
 */
import { ClipFile, removeOldTemps } from '../clip/clip_file';
import type { ClipConfig, ClipPacket } from '../clip/packets';

const named = (name: string) => Object.assign(new Error(name), { name });

class FakeFile {
	kind = 'file';
	bytes = new Uint8Array(0);
	lastModified = Date.now();
	constructor(public name: string, public parent: FakeDir) {}
	async getFile() {
		const { bytes, lastModified } = this;
		return { lastModified, stream: () => new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } }) };
	}
	async createWritable() {
		const root = this.parent.root;
		let data = new Uint8Array(0);
		const put = (chunk: any) => {
			if (root.writeError) throw root.writeError;
			const bytes: Uint8Array = chunk.data || chunk;
			const at: number = chunk.position ?? data.byteLength;
			if (at + bytes.byteLength > data.byteLength) {
				const grown = new Uint8Array(at + bytes.byteLength);
				grown.set(data);
				data = grown;
			}
			data.set(bytes, at);
		};
		return new WritableStream({ write: put, close: () => { this.bytes = data; } });
	}
	async move(dir: FakeDir, name: string) {
		if (!this.parent.root.canMove) throw named('NotSupportedError');
		await new Promise((r) => setTimeout(r, 1));
		delete this.parent.children[this.name];
		this.name = name;
		this.parent = dir;
		dir.children[name] = this;
	}
}

class FakeDir {
	kind = 'directory';
	children: Record<string, any> = {};
	canMove = true;
	writeError: Error | null = null;
	constructor(public name = '', private up: FakeDir | null = null) {}
	get root(): FakeDir {
		return this.up ? this.up.root : this;
	}
	async getFileHandle(name: string, o?: { create?: boolean }) {
		if (!this.children[name] && !o?.create) throw named('NotFoundError');
		return (this.children[name] ??= new FakeFile(name, this));
	}
	async getDirectoryHandle(name: string) {
		return (this.children[name] ??= new FakeDir(name, this));
	}
	async removeEntry(name: string) {
		if (!this.children[name]) throw named('NotFoundError');
		delete this.children[name];
	}
	async *entries() {
		yield* Object.entries(this.children);
	}
	list(): string[] {
		return Object.entries(this.children).flatMap(([n, c]) => (c instanceof FakeDir ? c.list().map((x) => `${n}/${x}`) : [n]));
	}
}

const avcC = new Uint8Array([1, 0x42, 0, 0x1f, 0xff, 0xe1, 0, 4, 0x67, 0x42, 0, 0x1f, 1, 0, 2, 0x68, 9]);
const config: ClipConfig = { codec: 'avc1.42001f', width: 1280, height: 720, description: avcC };

/** A phone's frames: about 60 a second, unevenly spaced, some missing. */
function phonePackets(n: number, c: (i: number) => ClipConfig = () => config): ClipPacket[] {
	let ts = 5e9;
	return Array.from({ length: n }, (_, i) => {
		ts += i % 29 === 28 ? 33333 : 12000 + ((i * 7919) % 9000);
		return { ts, key: i % 120 === 0, seq: i, data: new Uint8Array([0, 0, 0, 2, i % 120 === 0 ? 0x65 : 0x41, i & 255]), config: c(i) };
	});
}

function boxes(bytes: Uint8Array, path: string[]): DataView {
	let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	for (const want of path) {
		let off = 0;
		for (;;) {
			let size = view.getUint32(off);
			let head = 8;
			if (size === 1) {
				size = Number(view.getBigUint64(off + 8));
				head = 16;
			}
			const type = String.fromCharCode(...[4, 5, 6, 7].map((k) => view.getUint8(off + k)));
			if (type === want) {
				view = new DataView(view.buffer, view.byteOffset + off + head, size - head);
				break;
			}
			off += size;
			if (off >= view.byteLength) throw named('no ' + want);
		}
	}
	return view;
}

/** Decode times and composition offsets of the track, in seconds. */
function times(bytes: Uint8Array): { dts: number[]; offsets: number[]; keys: number[] } {
	const media = ['moov', 'trak', 'mdia'];
	const mdhd = boxes(bytes, [...media, 'mdhd']);
	const scale = mdhd.getUint32(mdhd.getUint8(0) ? 20 : 12);
	const table = [...media, 'minf', 'stbl'];
	const runs = (name: string): number[] => {
		const v = boxes(bytes, [...table, name]);
		const out: number[] = [];
		for (let i = 0; i < v.getUint32(4); i++) for (let k = 0; k < v.getUint32(8 + i * 8); k++) out.push(v.getInt32(12 + i * 8));
		return out;
	};
	const deltas = runs('stts');
	let t = 0;
	const dts = deltas.map((d) => (t += d) - d).map((u) => u / scale);
	let offsets = deltas.map(() => 0);
	try {
		offsets = runs('ctts').map((u) => u / scale);
	} catch (e) {
		// no offsets at all
	}
	const stss = boxes(bytes, [...table, 'stss']);
	const keys = Array.from({ length: stss.getUint32(4) }, (_, i) => stss.getUint32(8 + i * 4) - 1);
	return { dts, offsets, keys };
}

async function write(dir: FakeDir, packets: ClipPacket[]): Promise<ClipFile> {
	const file = new ClipFile(dir as any, packets[0], 0, () => {});
	packets.forEach((p) => file.push(p));
	return file;
}

// The browser's lock manager, as far as the writer uses it: one holder of a name at a time.
let held: Promise<unknown> = Promise.resolve();
const locks = { request: (_name: string, run: () => Promise<unknown>) => (held = held.then(run, run)) };
beforeAll(() => Object.defineProperty(globalThis.navigator, 'locks', { value: locks, configurable: true }));

describe('ClipFile', () => {
	it('keeps the capture time of every frame', async () => {
		const dir = new FakeDir();
		const packets = phonePackets(1200);
		await (await write(dir, packets)).finish('2026-12-23', '20.00');
		expect(dir.list()).toEqual(['2026-12-23/20.00.mp4']);
		const { dts, offsets, keys } = times(dir.children['2026-12-23'].children['20.00.mp4'].bytes);
		expect(dts).toHaveLength(1200);
		expect(keys).toEqual([0, 120, 240, 360, 480, 600, 720, 840, 960, 1080]);
		// Shown no earlier than decoded, and shown when it was filmed (the track counts 1/57600 s).
		expect(offsets.filter((o) => o < 0)).toHaveLength(0);
		const worst = Math.max(...dts.map((d, i) => Math.abs(d + offsets[i] - (packets[i].ts - packets[0].ts) / 1e6)));
		expect(worst).toBeLessThan(20e-6);
	});

	it('puts a new parameter set in front of the key frame it came with', async () => {
		const dir = new FakeDir();
		const other = { ...config, description: Uint8Array.from(avcC, (v, i) => (i === 16 ? 7 : v)) };
		await (await write(dir, phonePackets(240, (i) => (i < 120 ? config : other)))).finish('d', '4.00');
		const bytes: Uint8Array = dir.children.d.children['4.00.mp4'].bytes;
		// 120 frames of 6 bytes, then SPS and PPS with their lengths, then the key frame.
		const at = boxes(bytes, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stco']).getUint32(8) + 120 * 6;
		expect(bytes[at + 4]).toBe(0x67);
		expect([bytes[at + 12], bytes[at + 13]]).toEqual([0x68, 7]);
		expect(bytes[at + 14 + 4]).toBe(0x65);
	});

	it('gives every key frame its parameter set once the stream has changed it, also back to the first one', async () => {
		const other = { ...config, description: Uint8Array.from(avcC, (v, i) => (i === 16 ? 7 : v)) };
		// The PPS byte each key frame carries, null for a key frame on its own.
		const carried = async (c: (i: number) => ClipConfig) => {
			const dir = new FakeDir();
			await (await write(dir, phonePackets(720, c))).finish('d', '4.00');
			const bytes: Uint8Array = dir.children.d.children['4.00.mp4'].bytes;
			const sizes = boxes(bytes, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stsz']);
			let at = boxes(bytes, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stco']).getUint32(8);
			return Array.from({ length: 720 }, (_, i) => {
				const from = at;
				at += sizes.getUint32(12 + i * 4);
				return i % 120 ? undefined : bytes[from + 4] === 0x67 ? bytes[from + 13] : null;
			}).filter((v) => v !== undefined);
		};
		expect(await carried(() => config)).toEqual([null, null, null, null, null, null]);
		expect(await carried((i) => (i >= 120 && i < 360 ? other : config))).toEqual([null, 7, 7, 9, 9, 9]);
	});

	it('does not write over a clip of the same time', async () => {
		const dir = new FakeDir();
		for (let i = 0; i < 3; i++) await (await write(dir, phonePackets(60))).finish('d', '12.34');
		expect(dir.list()).toEqual(['d/12.34.mp4', 'd/12.34 (2).mp4', 'd/12.34 (3).mp4']);
	});

	it('gives two pages that finish at once a name each', async () => {
		const dir = new FakeDir();
		const files = await Promise.all([write(dir, phonePackets(60)), write(dir, phonePackets(90))]);
		await Promise.all(files.map((f) => f.finish('d', '12.34')));
		expect(dir.list()).toEqual(['d/12.34.mp4', 'd/12.34 (2).mp4']);
	});

	it('copies where the browser cannot move a file', async () => {
		const dir = new FakeDir();
		dir.canMove = false;
		await (await write(dir, phonePackets(60))).finish('d', '12.34');
		expect(dir.list()).toEqual(['d/12.34.mp4']);
		expect(times(dir.children.d.children['12.34.mp4'].bytes).dts).toHaveLength(60);
	});

	it('leaves nothing after a discard or a failed write', async () => {
		const dir = new FakeDir();
		await (await write(dir, phonePackets(60))).discard();
		expect(dir.list()).toEqual([]);
		dir.writeError = named('QuotaExceededError');
		await expect((await write(dir, phonePackets(60))).finish('d', '1.00')).rejects.toMatchObject({ name: 'QuotaExceededError' });
		expect(dir.list()).toEqual([]);
	});

	it('removes temporary files of an earlier page, not of a running one', async () => {
		const dir = new FakeDir();
		for (const [name, age] of [['.zkt-clip-1-a.tmp', 2], ['.zkt-clip-1-a.tmp.crswap', 2], ['.zkt-clip-2-b.tmp', 0], ['.zkt-clip-2-b.tmp.crswap', 0], ['mine.tmp', 9], ['mine.crswap', 9]] as const) {
			(await dir.getFileHandle(name, { create: true })).lastModified = Date.now() - age * 3600e3;
		}
		await removeOldTemps(dir as any);
		expect(dir.list().sort()).toEqual(['.zkt-clip-2-b.tmp', '.zkt-clip-2-b.tmp.crswap', 'mine.crswap', 'mine.tmp']);
	});
});
