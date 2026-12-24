/**
 * The phone's encoded frames of the last minute, exactly as they arrived, so an admin's "download
 * the log" also carries the picture the brain saw. Nothing is decoded or re-encoded here, and the
 * file only ever goes to the admin's own computer.
 *
 * The ring always starts on a key frame (with the decoder config in force there), so the file
 * decodes on its own. Brain frames are numbered by `seq`, the same number the log's frames carry.
 *
 * File: "ZKTCAMV1", then records, little endian, 32-byte header then payload:
 *   u8 type (1 = decoder config JSON, 2 = encoded frame)
 *   u8 key  (1 = key frame)
 *   u16 reserved
 *   u32 seq
 *   f64 tsUs      capture time on the phone's clock
 *   f64 arrivalMs when it arrived, performance.now() of this page
 *   u32 bytes
 */

export const RING_MAGIC = 'ZKTCAMV1';
export const RING_RECORD_HEADER = 32;

interface RingFrame {
	seq: number;
	key: boolean;
	tsUs: number;
	arrivalMs: number;
	data: Uint8Array;
	/** The decoder config this frame needs (JSON). */
	config: string;
}

export class VideoRing {
	private frames: RingFrame[] = [];
	private config: string | null = null;
	private bytes = 0;

	constructor(private windowMs: number, private maxBytes = 64 * 1024 * 1024) {}

	setConfig(json: string): void {
		this.config = json;
	}

	push(seq: number, key: boolean, tsUs: number, arrivalMs: number, data: Uint8Array): void {
		// A frame before the first config cannot be decoded from the file.
		if (this.config === null) return;
		if (!this.frames.length && !key) return;
		const last = this.frames.length ? this.frames[this.frames.length - 1].tsUs : -Infinity;
		if (!Number.isFinite(tsUs) || tsUs <= last) return;
		this.frames.push({ seq, key, tsUs, arrivalMs, data, config: this.config });
		this.bytes += data.byteLength;
		this.trim();
	}

	/** Drops whole groups of pictures from the front: the ones outside the window, then the ones over the size. */
	private trim(): void {
		const newest = this.frames[this.frames.length - 1].tsUs;
		const floor = newest - this.windowMs * 1000;
		for (;;) {
			let next = -1;
			for (let i = 1; i < this.frames.length; i++) {
				if (this.frames[i].key) {
					next = i;
					break;
				}
			}
			const tooBig = this.bytes > this.maxBytes;
			if (!tooBig && (next < 0 || this.frames[next].tsUs > floor)) return;
			// a single group over the size: start again at the next key frame
			for (const f of this.frames.splice(0, next < 0 ? this.frames.length : next)) this.bytes -= f.data.byteLength;
			if (!this.frames.length) return;
		}
	}

	clear(): void {
		this.frames = [];
		this.bytes = 0;
		this.config = null;
	}

	get size(): number {
		return this.frames.length;
	}

	toBytes(): Uint8Array {
		const enc = new TextEncoder();
		const parts: Uint8Array[] = [enc.encode(RING_MAGIC)];
		let config: string | null = null;
		const record = (type: number, f: RingFrame | null, body: Uint8Array) => {
			const head = new Uint8Array(RING_RECORD_HEADER);
			const dv = new DataView(head.buffer);
			dv.setUint8(0, type);
			dv.setUint8(1, f && f.key ? 1 : 0);
			dv.setUint32(4, f ? f.seq >>> 0 : 0, true);
			dv.setFloat64(8, f ? f.tsUs : 0, true);
			dv.setFloat64(16, f ? f.arrivalMs : 0, true);
			dv.setUint32(24, body.byteLength, true);
			parts.push(head, body);
		};
		for (const f of this.frames) {
			if (f.config !== config) {
				config = f.config;
				record(1, null, enc.encode(config));
			}
			record(2, f, f.data);
		}
		let total = 0;
		for (const p of parts) total += p.byteLength;
		const out = new Uint8Array(total);
		let off = 0;
		for (const p of parts) {
			out.set(p, off);
			off += p.byteLength;
		}
		return out;
	}
}

export type RingRecord =
	| { type: 'config'; config: unknown }
	| { type: 'frame'; seq: number; key: boolean; tsUs: number; arrivalMs: number; data: Uint8Array };

/** Reads a file written by toBytes (tests and the analysis tools). */
export function parseRing(bytes: Uint8Array): RingRecord[] {
	const magic = new TextDecoder().decode(bytes.subarray(0, RING_MAGIC.length));
	if (magic !== RING_MAGIC) throw new Error('not a ' + RING_MAGIC + ' file');
	const out: RingRecord[] = [];
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let off = RING_MAGIC.length;
	while (off < bytes.byteLength) {
		const type = dv.getUint8(off);
		const len = dv.getUint32(off + 24, true);
		const body = bytes.subarray(off + RING_RECORD_HEADER, off + RING_RECORD_HEADER + len);
		if (type === 1) out.push({ type: 'config', config: JSON.parse(new TextDecoder().decode(body)) });
		else
			out.push({
				type: 'frame',
				key: dv.getUint8(off + 1) === 1,
				seq: dv.getUint32(off + 4, true),
				tsUs: dv.getFloat64(off + 8, true),
				arrivalMs: dv.getFloat64(off + 16, true),
				data: body,
			});
		off += RING_RECORD_HEADER + len;
	}
	return out;
}
