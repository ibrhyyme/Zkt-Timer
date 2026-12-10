/**
 * Phone camera transport ("dc"): the phone encodes with WebCodecs and sends every encoded frame
 * over an ordered, reliable WebRTC data channel. Nothing is ever skipped on the way: a lost Wi-Fi
 * packet is resent (a few ms on a LAN) and the frame arrives a little late instead of never. RTP
 * video lost 12-14% of the frames on real Wi-Fi, which a timer cannot afford. The capture time
 * travels with every frame, so the desktop times the solve from when the phone saw it.
 *
 * Wire format, little endian, 24-byte header then payload:
 *   u8 type (1 = piece of an encoded frame, 2 = decoder config JSON)
 *   u8 key  (1 = key frame)
 *   u16 pieceIdx, u16 pieceCount, u16 reserved
 *   u32 seq (encoded frame number)
 *   f64 timestampUs (capture time on the phone's clock)
 *   u32 totalBytes (whole frame)
 */
export const HEADER = 24;
// Safe under every browser's SCTP message limit.
export const PIECE = 16 * 1024;

export interface WireDecoderConfig {
	codec: string;
	codedWidth?: number;
	codedHeight?: number;
	/** base64 of the avcC box, when the encoder gives one */
	description?: string | null;
}

export type WireMessage =
	| { kind: 'config'; config: WireDecoderConfig }
	| { kind: 'frame'; seq: number; key: boolean; tsUs: number; data: Uint8Array; arrival: number };

function header(type: number, key: boolean, idx: number, count: number, seq: number, tsUs: number, total: number): Uint8Array {
	const buf = new ArrayBuffer(HEADER);
	const dv = new DataView(buf);
	dv.setUint8(0, type);
	dv.setUint8(1, key ? 1 : 0);
	dv.setUint16(2, idx, true);
	dv.setUint16(4, count, true);
	dv.setUint32(8, seq >>> 0, true);
	dv.setFloat64(12, tsUs, true);
	dv.setUint32(20, total, true);
	return new Uint8Array(buf);
}

export function packFrame(seq: number, key: boolean, tsUs: number, data: Uint8Array): ArrayBuffer[] {
	const count = Math.max(1, Math.ceil(data.byteLength / PIECE));
	const out: ArrayBuffer[] = [];
	for (let i = 0; i < count; i++) {
		const part = data.subarray(i * PIECE, Math.min(data.byteLength, (i + 1) * PIECE));
		const msg = new Uint8Array(HEADER + part.byteLength);
		msg.set(header(1, key, i, count, seq, tsUs, data.byteLength), 0);
		msg.set(part, HEADER);
		out.push(msg.buffer);
	}
	return out;
}

export function packConfig(config: WireDecoderConfig): ArrayBuffer {
	const body = new TextEncoder().encode(JSON.stringify(config));
	const msg = new Uint8Array(HEADER + body.byteLength);
	msg.set(header(2, false, 0, 1, 0, 0, body.byteLength), 0);
	msg.set(body, HEADER);
	return msg.buffer;
}

/** Joins the pieces back. The channel is ordered, so one frame's pieces arrive back to back. */
export class Reassembler {
	private cur: { seq: number; key: boolean; tsUs: number; data: Uint8Array; off: number } | null = null;

	push(buf: ArrayBuffer, now: number): WireMessage | null {
		const dv = new DataView(buf);
		const type = dv.getUint8(0);
		if (type === 2) {
			return { kind: 'config', config: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, HEADER))) };
		}
		if (type !== 1) return null;
		const idx = dv.getUint16(2, true);
		const count = dv.getUint16(4, true);
		const seq = dv.getUint32(8, true);
		if (idx === 0) {
			this.cur = { seq, key: dv.getUint8(1) === 1, tsUs: dv.getFloat64(12, true), data: new Uint8Array(dv.getUint32(20, true)), off: 0 };
		}
		const c = this.cur;
		if (!c || c.seq !== seq) return null;
		const part = new Uint8Array(buf, HEADER);
		if (c.off + part.byteLength > c.data.byteLength) {
			this.cur = null;
			return null;
		}
		c.data.set(part, c.off);
		c.off += part.byteLength;
		if (idx + 1 < count) return null;
		this.cur = null;
		return { kind: 'frame', seq: c.seq, key: c.key, tsUs: c.tsUs, data: c.data, arrival: now };
	}
}

export function toB64(buf: ArrayBuffer | ArrayBufferView): string {
	const u = ArrayBuffer.isView(buf) ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : new Uint8Array(buf);
	let s = '';
	for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
	return btoa(s);
}

export function fromB64(s: string): Uint8Array {
	const bin = atob(s);
	const u = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
	return u;
}

/** iPhone, iPad and desktop Safari: every browser there is WebKit. */
export function isAppleWebKit(ua: string, maxTouchPoints = 0): boolean {
	if (/iPhone|iPad|iPod/.test(ua)) return true;
	if (/Macintosh/.test(ua) && maxTouchPoints > 1) return true;
	return /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|Android/.test(ua);
}

// H.264 level byte for a size and rate (MyCam/PHONE_CAMERA's table, tested on an iPhone 13).
function h264Level(w: number, h: number, fps: number): string {
	const px = w * h;
	if (px <= 1280 * 720) return fps <= 30 ? '1f' : '20';
	if (px <= 1920 * 1088) return fps <= 30 ? '28' : '2a';
	return fps <= 30 ? '33' : '34';
}

/**
 * Encoder candidates, best first. High profile only on WebKit: Chrome's software encoder
 * advertises High and then stalls the sender after ~30 s (OmniCam's measurement). VP8 last.
 */
export function codecCandidates(w: number, h: number, fps: number, apple: boolean): string[] {
	const lv = h264Level(w, h, fps);
	return apple ? [`avc1.6400${lv}`, `avc1.4200${lv}`, 'vp8'] : [`avc1.4200${lv}`, `avc1.4d00${lv}`, 'vp8'];
}

/**
 * Starting (and ceiling) bitrate; the phone lowers it under back-pressure. The hand model reads
 * 640 px, and every extra Mbps makes Wi-Fi bursts back the channel up (6 Mbps on 720p60 stepped
 * down 9 times in 132 s on the first iPhone run, 3.5 Mbps did not).
 */
export function targetBitrate(w: number, h: number, fps: number): number {
	const px = w * h;
	const base = px >= 3840 * 2160 ? 12e6 : px >= 1920 * 1080 ? 5e6 : 2.5e6;
	return Math.round(fps >= 60 ? base * 1.4 : base);
}

/**
 * Which way the picture has to turn to stand upright. A browser that labels its frames
 * (VideoFrame.rotation) says it; Safari on iPhone hands over the sensor's own landscape pixels
 * however the phone is held, so it is the sensor's 90 degrees plus the phone's turn, read from
 * the screen angle (counter-clockwise, 90 = top of the phone to the left). Verified on an
 * iPhone (iOS 18.7) on 2026-11-08.
 */
export function frameRotation(labelled: number | null, apple: boolean, frameW: number, frameH: number, screenAngle: number): number {
	const norm = (a: number) => ((a % 360) + 360) % 360;
	if (labelled !== null) return norm(labelled);
	if (apple && frameW > frameH) return norm(90 + (360 - norm(screenAngle)));
	return 0;
}

/**
 * Maps the phone's capture clock onto this page's performance.now(). The least delayed frame
 * so far gives the offset (arrival - capture = clock offset + the shortest trip), so the offset
 * only ever goes down. A solve is timed between two capture times, so the trip itself never
 * enters a measured time; the mapping only lines the phone's frames up with the desktop clock
 * (inspection, the frozen digits).
 */
export class PhoneClock {
	private offset: number | null = null;

	toLocal(captureMs: number, arrivalMs: number): number {
		const d = arrivalMs - captureMs;
		if (this.offset === null || d < this.offset) this.offset = d;
		return captureMs + this.offset;
	}

	reset(): void {
		this.offset = null;
	}
}
