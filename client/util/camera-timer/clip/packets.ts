/** One encoded H264 frame, from the phone as it arrived or from this computer's encoder. */
export interface ClipPacket {
	/** Capture time in microseconds on the source's own clock. */
	ts: number;
	key: boolean;
	seq: number;
	data: Uint8Array;
	config: ClipConfig;
}

export interface ClipConfig {
	codec: string;
	width: number;
	height: number;
	/** The avcC box; null for a codec without one. */
	description: Uint8Array | null;
}

/** The newest frames of the running source, whole groups of pictures, starting on a key frame. */
export class PacketRing {
	private packets: ClipPacket[] = [];

	constructor(private windowUs: number) {}

	/** False for a frame that cannot be kept: before the first key frame, or not later than the last one. */
	push(p: ClipPacket): boolean {
		if (!this.packets.length ? !p.key : p.ts <= this.lastTs!) return false;
		this.packets.push(p);
		const floor = p.ts - this.windowUs;
		for (;;) {
			const next = this.packets.findIndex((q, i) => i > 0 && q.key);
			if (next < 0 || this.packets[next].ts > floor) return true;
			this.packets.splice(0, next);
		}
	}

	/** Everything from the last key frame at or before `ts` (from the oldest one when none is that old). */
	from(ts: number): ClipPacket[] {
		let first = 0;
		this.packets.forEach((p, i) => {
			if (p.key && p.ts <= ts) first = i;
		});
		return this.packets.slice(first);
	}

	tsOf(seq: number): number | null {
		const hit = this.packets.find((p) => p.seq === seq);
		return hit ? hit.ts : null;
	}

	get lastTs(): number | null {
		return this.packets.length ? this.packets[this.packets.length - 1].ts : null;
	}

	clear(): void {
		this.packets = [];
	}
}

export function sameBytes(a: Uint8Array | null, b: Uint8Array | null): boolean {
	if (!a || !b) return a === b;
	return a.byteLength === b.byteLength && a.every((v, i) => v === b[i]);
}

/**
 * The parameter sets (SPS, PPS) of an avcC box as length-prefixed NAL units, ready to stand in
 * front of a key frame. An mp4 track names one decoder config; a stream that gets a new one on
 * the way (the phone's encoder after a bitrate step) carries it in the frames from there on.
 */
export function parameterSets(avcC: Uint8Array): Uint8Array {
	const lengthSize = (avcC[4] & 3) + 1;
	const units: Uint8Array[] = [];
	let off = 5;
	const read = (count: number) => {
		for (let i = 0; i < count; i++) {
			const len = (avcC[off] << 8) | avcC[off + 1];
			units.push(avcC.subarray(off + 2, off + 2 + len));
			off += 2 + len;
		}
	};
	read(avcC[off++] & 31);
	read(avcC[off++]);
	const out = new Uint8Array(units.reduce((n, u) => n + lengthSize + u.byteLength, 0));
	let at = 0;
	for (const u of units) {
		for (let i = 0; i < lengthSize; i++) out[at + i] = (u.byteLength >>> (8 * (lengthSize - 1 - i))) & 255;
		out.set(u, at + lengthSize);
		at += lengthSize + u.byteLength;
	}
	return out;
}
