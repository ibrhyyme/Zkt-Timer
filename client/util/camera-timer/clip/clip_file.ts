import { EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, StreamTarget } from 'mediabunny';
import { ClipConfig, ClipPacket, parameterSets, sameBytes } from './packets';
import { clipFileName } from './names';

// Encoded frames waiting for the disk. Past this the disk is not keeping up and the clip is given up.
const MAX_WAITING_BYTES = 64 * 1024 * 1024;
const WRITE_CHUNK = 1024 * 1024;

// Until a file is closed Chrome keeps its bytes next to it, in <name>.crswap.
const TEMP = /^\.zkt-clip-.*\.tmp(\.crswap)?$/;
const TEMP_MAX_AGE_MS = 60 * 60 * 1000;

/** Removes what a page closed in the middle of a solve left behind. */
export async function removeOldTemps(dir: FileSystemDirectoryHandle): Promise<void> {
	for await (const [name, handle] of (dir as any).entries()) {
		if (handle.kind !== 'file' || !TEMP.test(name)) continue;
		const file = await handle.getFile();
		if (Date.now() - file.lastModified > TEMP_MAX_AGE_MS) await dir.removeEntry(name);
	}
}

async function freeName(day: FileSystemDirectoryHandle, name: string): Promise<string> {
	for (let n = 1; ; n++) {
		const file = clipFileName(name, n);
		try {
			await day.getFileHandle(file);
		} catch (e: any) {
			if (e?.name === 'NotFoundError') return file;
			throw e;
		}
	}
}

/**
 * One solve's mp4, written to disk while the solve runs, so its length does not matter. It
 * carries a temporary name until the solve is saved and its time is known; a discarded one is
 * removed. Frames keep their capture times, counted from the first one.
 */
export class ClipFile {
	private waiting = 0;
	private failure: unknown = null;
	private chain: Promise<void>;
	private temp: FileSystemFileHandle | null = null;
	private writable: any = null;
	private output: Output | null = null;
	private source: EncodedVideoPacketSource | null = null;
	private frameS = 1 / 60;
	private lastTs: number;
	/** The stream has had another parameter set than the one the track names. */
	private changed = false;

	constructor(
		private dir: FileSystemDirectoryHandle,
		private first: ClipPacket,
		private rotation: number,
		private onFail: (e: unknown) => void
	) {
		this.lastTs = first.ts;
		this.chain = this.open().catch((e) => this.fail(e));
	}

	private async open(): Promise<void> {
		this.temp = await this.dir.getFileHandle(`.zkt-clip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`, { create: true });
		this.writable = await (this.temp as any).createWritable();
		this.source = new EncodedVideoPacketSource(this.first.config.codec.startsWith('vp8') ? 'vp8' : 'avc');
		this.output = new Output({
			format: new Mp4OutputFormat({ fastStart: false }),
			target: new StreamTarget(this.writable, { chunked: true, chunkSize: WRITE_CHUNK }),
		});
		this.output.addVideoTrack(this.source, { rotation: this.rotation as 0 | 90 | 180 | 270 });
		await this.output.start();
	}

	private fail(e: unknown): void {
		if (this.failure !== null) return;
		this.failure = e;
		this.onFail(e);
	}

	/** Whether frames of this config can go on in this file. */
	takes(c: ClipConfig): boolean {
		const start = this.first.config;
		return c.width === start.width && c.height === start.height && c.codec.slice(0, 4) === start.codec.slice(0, 4);
	}

	push(p: ClipPacket): void {
		if (this.failure !== null) return;
		if (this.waiting > MAX_WAITING_BYTES) {
			this.fail(new Error('the disk does not keep up'));
			return;
		}
		const c = p.config;
		const start = this.first.config;
		if (p.key && !sameBytes(c.description, start.description)) this.changed = true;
		// From then on every key frame brings its own, so that going back to the first one works too,
		// and playback can begin at any of them.
		const data = p.key && c.description && this.changed ? join(parameterSets(c.description), p.data) : p.data;
		this.waiting += data.byteLength;
		this.chain = this.chain
			.then(async () => {
				if (this.failure !== null) return;
				if (p.ts > this.lastTs) this.frameS = (p.ts - this.lastTs) / 1e6;
				this.lastTs = p.ts;
				const meta: any = {
					decoderConfig: {
						codec: start.codec,
						codedWidth: start.width,
						codedHeight: start.height,
						description: start.description || undefined,
					},
				};
				const packet = new EncodedPacket(data, p.key ? 'key' : 'delta', (p.ts - this.first.ts) / 1e6, this.frameS);
				await this.source!.add(packet, meta);
			})
			.catch((e) => this.fail(e))
			.then(() => {
				this.waiting -= data.byteLength;
			});
	}

	/** Completes the file under its real name and returns that name. */
	async finish(dayName: string, name: string): Promise<string> {
		await this.chain;
		if (this.failure === null) {
			try {
				await this.output!.finalize();
				const day = await this.dir.getDirectoryHandle(dayName, { create: true });
				// Another tab may be saving the same time into the same folder.
				return await navigator.locks.request('zkt-camera-clip-name', async () => {
					const file = await freeName(day, name);
					await this.rename(day, file);
					return file;
				});
			} catch (e) {
				this.fail(e);
			}
		}
		await this.cleanUp();
		throw this.failure;
	}

	private async rename(day: FileSystemDirectoryHandle, file: string): Promise<void> {
		const temp = this.temp as any;
		try {
			await temp.move(day, file);
			return;
		} catch (e) {
			// A browser that cannot move files of a real folder: copy it over below.
		}
		const target: any = await day.getFileHandle(file, { create: true });
		try {
			await (await temp.getFile()).stream().pipeTo(await target.createWritable());
		} catch (e) {
			await day.removeEntry(file).catch(() => {});
			throw e;
		}
		await this.dir.removeEntry(temp.name);
	}

	async discard(): Promise<void> {
		await this.chain;
		await this.cleanUp();
	}

	private async cleanUp(): Promise<void> {
		try {
			await this.output?.cancel();
		} catch (e) {
			// the stream may be broken already
		}
		await this.writable?.abort().catch(() => {});
		if (this.temp) await this.dir.removeEntry(this.temp.name).catch(() => {});
	}
}

function join(a: Uint8Array, b: Uint8Array): Uint8Array {
	const out = new Uint8Array(a.byteLength + b.byteLength);
	out.set(a, 0);
	out.set(b, a.byteLength);
	return out;
}
