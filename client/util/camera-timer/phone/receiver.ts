import { socketClient } from '../../socket/socketio';
import { fromB64, PhoneClock, Reassembler, WireDecoderConfig, WireMessage } from './wire';
import { CONNECT_TIMEOUT_MS, isLocalRoute, localOnly, ROUTE_CHECKS, RTC_CONFIG, waitIceComplete } from './signal';
import { VideoRing } from './video_ring';
import type { ClipTap } from '../clip/tap';

/**
 * The desktop side of the phone camera: pairing by QR (server/camera_link), then the phone's
 * encoded frames over a reliable data channel, decoded here into VideoFrames that carry the
 * phone's capture time mapped onto this page's clock. The engine takes it from there exactly as
 * it takes a local camera's frames.
 */

export type ReceiverStage = 'pairing' | 'connecting' | 'connected' | 'lost' | 'error';

export interface ReceiverStatus {
	stage: ReceiverStage;
	/** The QR's one-shot token while pairing. */
	token: string | null;
	/** The phone's torch: null when it has none (or nothing connected yet). */
	torch: boolean | null;
	/** Degrees the picture has to turn to stand upright. */
	rotation: number;
}

export function phoneReceiverSupported(): boolean {
	return (
		typeof window !== 'undefined' &&
		typeof (window as any).VideoDecoder !== 'undefined' &&
		typeof (window as any).EncodedVideoChunk !== 'undefined' &&
		typeof (window as any).MediaStreamTrackGenerator === 'function' &&
		typeof RTCPeerConnection !== 'undefined'
	);
}

export function cameraLinkUrl(origin: string, token: string): string {
	return `${origin}/camera-link#${token}`;
}

const TOKEN_TIMEOUT_MS = 2000;
// Frames inside the decoder at once: more than the phone can hold back in a stall.
const MAX_DECODING = 900;
// Messages kept until the connection is known to be local.
const MAX_WAITING = 1000;
// Decoders in a row that gave no picture.
const MAX_DEAD_DECODERS = 3;

export class PhoneReceiver {
	status: ReceiverStatus = { stage: 'pairing', token: null, torch: null, rotation: 0 };
	onStatus: ((s: ReceiverStatus) => void) | null = null;
	/**
	 * A decoded frame, its capture time and its number. Owns the frame. Times are exact against each
	 * other; clockShift lines them up with performance.now().
	 */
	onFrame: ((frame: any, t: number, id: number) => void) | null = null;
	/** What the phone says about its camera (settings, capabilities), for the admin log. */
	onInfo: ((info: Record<string, unknown>) => void) | null = null;

	private pc: RTCPeerConnection | null = null;
	private ctl: RTCDataChannel | null = null;
	private decoder: any = null;
	private configKey: string | null = null;
	private waitKey = true;
	/** The current decoder has given at least one frame. */
	private decoded = false;
	private deadDecoders = 0;
	private arrivals = new Map<number, { arrival: number; seq: number }>();
	private clock = new PhoneClock();
	private closed = false;
	private refreshTimer: ReturnType<typeof setTimeout> | null = null;
	private connectTimer: ReturnType<typeof setTimeout> | null = null;
	private routeTimer: ReturnType<typeof setInterval> | null = null;
	/** The connection was seen to stay in the local network; no picture is used before that. */
	private routeOk = false;
	private routeChecks = 0;
	private asm = new Reassembler();
	private waiting: { data: ArrayBuffer; at: number }[] = [];
	private ring: VideoRing | null = null;
	private clip: ClipTap | null = null;

	private set(partial: Partial<ReceiverStatus>): void {
		this.status = { ...this.status, ...partial };
		this.onStatus?.(this.status);
	}

	start(): void {
		const socket = socketClient();
		socket.on('camlink:joined', this.onJoined);
		socket.on('camlink:signal', this.onSignal);
		// A socket that reconnected (tab hidden, network blip) has a new id: the old token points
		// at nobody, so a QR still on screen gets a fresh one.
		socket.on('connect', this.onReconnect);
		this.requestToken();
	}

	/** A new QR: after a lost link, or when the user asks. */
	repair(): void {
		this.dropPeer();
		this.forgetVideo();
		this.set({ stage: 'pairing', token: null, torch: null, rotation: 0 });
		this.requestToken();
	}

	private requestToken(): void {
		if (this.closed) return;
		if (this.refreshTimer) clearTimeout(this.refreshTimer);
		socketClient().timeout(TOKEN_TIMEOUT_MS).emit('camlink:create', (err: unknown, a: any) => {
			if (this.closed || this.status.stage !== 'pairing') return;
			// A socket that has only just connected can lose what it sends first.
			if (err) {
				this.requestToken();
				return;
			}
			if (!a?.token) {
				this.set({ stage: 'error', token: null });
				return;
			}
			this.set({ token: a.token });
			// Renewed a little before the server forgets it, while nobody has scanned it.
			const ttl = typeof a.ttl === 'number' ? a.ttl : 600;
			this.refreshTimer = setTimeout(() => {
				if (this.status.stage === 'pairing') this.requestToken();
			}, Math.max(30, ttl - 30) * 1000);
		});
	}

	private onReconnect = () => {
		if (this.status.stage !== 'pairing') return;
		this.set({ token: null });
		this.requestToken();
	};

	private onJoined = async () => {
		if (this.closed || this.status.stage !== 'pairing') return;
		if (this.refreshTimer) clearTimeout(this.refreshTimer);
		this.set({ stage: 'connecting', token: null });
		const pc = new RTCPeerConnection(RTC_CONFIG);
		this.pc = pc;
		this.clock.reset();
		this.connectTimer = setTimeout(() => {
			if (this.status.stage === 'connecting') this.lose();
		}, CONNECT_TIMEOUT_MS);
		const video = pc.createDataChannel('video', { ordered: true });
		video.binaryType = 'arraybuffer';
		video.onmessage = (e) => {
			if (pc === this.pc) this.onVideoMessage(e.data, performance.now());
		};
		const ctl = pc.createDataChannel('ctl');
		this.ctl = ctl;
		ctl.onmessage = (e) => {
			try {
				this.onControl(JSON.parse(e.data));
			} catch (err) {
				// a malformed message is ignored
			}
		};
		// the phone closed the link
		ctl.onclose = () => {
			if (pc === this.pc) this.lose();
		};
		pc.onconnectionstatechange = () => {
			if (pc !== this.pc) return;
			const s = pc.connectionState;
			if (s === 'connected') {
				this.set({ stage: 'connected' });
				this.checkRoute(pc);
				this.routeTimer ??= setInterval(() => this.checkRoute(pc), 1000);
			} else if (s === 'disconnected') this.set({ stage: 'lost' }); // may heal
			else if (s === 'failed' || s === 'closed') this.lose();
		};
		try {
			await pc.setLocalDescription(await pc.createOffer());
			await waitIceComplete(pc);
			if (pc !== this.pc) return;
			const local = localOnly(pc.localDescription!.sdp);
			if (!local.candidates) throw new Error('no local network');
			socketClient().emit('camlink:signal', { kind: 'offer', sdp: local.sdp });
		} catch (e) {
			if (pc === this.pc) this.lose();
		}
	};

	private onSignal = async (data: any) => {
		const pc = this.pc;
		if (!pc || data?.kind !== 'answer' || pc.signalingState !== 'have-local-offer') return;
		try {
			const remote = localOnly(data.sdp);
			if (!remote.candidates) throw new Error('no local network');
			await pc.setRemoteDescription({ type: 'answer', sdp: remote.sdp });
		} catch (e) {
			if (pc === this.pc) this.lose();
		}
	};

	/** Once connected and every second after: a connection outside the local network ends. */
	private async checkRoute(pc: RTCPeerConnection): Promise<void> {
		const ok = await isLocalRoute(pc).catch(() => true);
		if (pc !== this.pc) return;
		if (!ok) {
			if (this.routeOk || ++this.routeChecks >= ROUTE_CHECKS) this.lose();
			return;
		}
		this.routeOk = true;
		const waiting = this.waiting;
		this.waiting = [];
		for (const m of waiting) if (pc === this.pc) this.onVideoMessage(m.data, m.at);
	}

	private onControl(msg: any): void {
		if (msg?.type === 'info') {
			this.set({ torch: typeof msg.torch === 'boolean' ? msg.torch : null });
			this.onInfo?.(msg);
		} else if (msg?.type === 'orient' && typeof msg.rotation === 'number') {
			this.set({ rotation: ((Math.round(msg.rotation / 90) * 90) % 360 + 360) % 360 });
		} else if (msg?.type === 'torch') {
			if (this.status.torch !== null) this.set({ torch: !!msg.on });
		}
	}

	private sendControl(msg: Record<string, unknown>): void {
		if (this.ctl && this.ctl.readyState === 'open') this.ctl.send(JSON.stringify(msg));
	}

	/** Keeps the last windowMs of encoded frames for the admin log (0: off, and forget them). */
	recordVideo(windowMs: number): void {
		if (windowMs > 0) this.ring ??= new VideoRing(windowMs);
		else this.ring = null;
	}

	/** The recorded frames as a file (video_ring.ts), or null when there are none. */
	exportVideo(): Uint8Array | null {
		return this.ring && this.ring.size ? this.ring.toBytes() : null;
	}

	/** Hands the encoded frames to the clip recorder too (null: off). */
	setClip(tap: ClipTap | null): void {
		this.clip = tap;
		if (tap && this.configKey) tap.phoneConfig(JSON.parse(this.configKey));
	}

	/** ms to add to a frame's time to put it on performance.now()'s clock. */
	get clockShift(): number {
		return this.clock.shift;
	}

	setTorch(on: boolean): void {
		this.sendControl({ type: 'torch', on });
	}

	private onVideoMessage(data: ArrayBuffer, now: number): void {
		if (!this.routeOk) {
			if (this.waiting.push({ data, at: now }) > MAX_WAITING) this.lose();
			return;
		}
		try {
			const m = this.asm.push(data, now);
			if (m) this.onWire(m);
		} catch (e) {
			// not this format, or settings no decoder takes
			this.lose();
		}
	}

	private onWire(m: WireMessage): void {
		if (m.kind === 'config') {
			this.configure(m.config);
			this.ring?.setConfig(JSON.stringify(m.config));
			this.clip?.phoneConfig(m.config);
			return;
		}
		this.ring?.push(m.seq, m.key, m.tsUs, m.arrival, m.data);
		this.clip?.phoneFrame(m.seq, m.key, m.tsUs, m.data);
		// A decoder that died starts again from a key frame; the phone sends its config only once.
		if (!this.decoder && m.key && this.configKey) this.configure(JSON.parse(this.configKey));
		if (!this.decoder || this.decoder.state !== 'configured' || (this.waitKey && !m.key)) return;
		if (this.decoder.decodeQueueSize >= MAX_DECODING) {
			if (!this.waitKey) this.sendControl({ type: 'keyframe' });
			this.waitKey = true;
			return;
		}
		this.waitKey = false;
		this.arrivals.set(m.tsUs, { arrival: m.arrival, seq: m.seq });
		if (this.arrivals.size > MAX_DECODING) this.arrivals.delete(this.arrivals.keys().next().value as number);
		try {
			this.decoder.decode(new (window as any).EncodedVideoChunk({ type: m.key ? 'key' : 'delta', timestamp: m.tsUs, data: m.data }));
		} catch (e) {
			this.waitKey = true;
			this.sendControl({ type: 'keyframe' });
		}
	}

	// The phone sends a decoder config with every key frame after an encoder (re)configure,
	// bitrate steps included. Same config: nothing to do. A new one goes to the SAME decoder:
	// configure() queues behind the chunks already submitted, so no frame in flight is lost.
	private configure(cfg: WireDecoderConfig): void {
		const key = JSON.stringify(cfg);
		if (key === this.configKey && this.decoder?.state === 'configured') return;
		if (!this.decoder || this.decoder.state === 'closed') {
			const decoder = new (window as any).VideoDecoder({
				output: (frame: any) => this.onDecoded(frame),
				error: () => {
					// an errored decoder is closed; the next key frame makes a new one
					if (this.decoder !== decoder) return;
					this.decoder = null;
					this.waitKey = true;
					if (this.decoded) this.sendControl({ type: 'keyframe' });
					else if (++this.deadDecoders >= MAX_DEAD_DECODERS) this.lose();
				},
			});
			this.decoder = decoder;
			this.decoded = false;
		}
		const conf: any = { codec: cfg.codec, optimizeForLatency: true };
		if (cfg.description) conf.description = fromB64(cfg.description);
		if (cfg.codedWidth) {
			conf.codedWidth = cfg.codedWidth;
			conf.codedHeight = cfg.codedHeight;
		}
		this.decoder.configure(conf);
		this.configKey = key;
		// the key frame this config came with is next on the channel
		this.waitKey = true;
	}

	private onDecoded(frame: any): void {
		this.decoded = true;
		this.deadDecoders = 0;
		const meta = this.arrivals.get(frame.timestamp);
		this.arrivals.delete(frame.timestamp);
		if (this.closed || !meta || !this.onFrame) {
			frame.close();
			return;
		}
		this.onFrame(frame, this.clock.toLocal(frame.timestamp / 1000, meta.arrival), meta.seq);
	}

	/** The link is over: close it at once. What was recorded stays until a new phone or close(). */
	private lose(): void {
		this.dropPeer();
		this.set({ stage: 'lost' });
	}

	private dropPeer(): void {
		if (this.connectTimer) clearTimeout(this.connectTimer);
		if (this.routeTimer) clearInterval(this.routeTimer);
		this.routeTimer = null;
		this.routeOk = false;
		this.routeChecks = 0;
		this.waiting = [];
		this.asm = new Reassembler();
		this.deadDecoders = 0;
		const pc = this.pc;
		this.pc = null;
		this.ctl = null;
		pc?.close();
		try {
			if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
		} catch (e) {
			// closing anyway
		}
		this.decoder = null;
		this.configKey = null;
		this.waitKey = true;
		this.arrivals.clear();
	}

	private forgetVideo(): void {
		// a new phone numbers its frames from 0 again
		this.ring?.clear();
		this.clip?.phoneReset();
	}

	close(): void {
		this.closed = true;
		if (this.refreshTimer) clearTimeout(this.refreshTimer);
		const socket = socketClient();
		socket.off('camlink:joined', this.onJoined);
		socket.off('camlink:signal', this.onSignal);
		socket.off('connect', this.onReconnect);
		this.dropPeer();
		this.forgetVideo();
		this.onFrame = null;
		this.onStatus = null;
		this.onInfo = null;
		this.ring = null;
		this.clip = null;
	}
}
