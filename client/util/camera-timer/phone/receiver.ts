import { socketClient } from '../../socket/socketio';
import { fromB64, PhoneClock, Reassembler, WireDecoderConfig } from './wire';
import { RTC_CONFIG, waitIceComplete } from './signal';
import { VideoRing } from './video_ring';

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

export class PhoneReceiver {
	status: ReceiverStatus = { stage: 'pairing', token: null, torch: null, rotation: 0 };
	onStatus: ((s: ReceiverStatus) => void) | null = null;
	/** A decoded frame, its capture time on performance.now()'s clock and its number. Owns the frame. */
	onFrame: ((frame: any, t: number, id: number) => void) | null = null;
	/** What the phone says about its camera (settings, capabilities), for the admin log. */
	onInfo: ((info: Record<string, unknown>) => void) | null = null;

	private pc: RTCPeerConnection | null = null;
	private ctl: RTCDataChannel | null = null;
	private decoder: any = null;
	private configKey: string | null = null;
	private waitKey = true;
	private arrivals = new Map<number, { arrival: number; seq: number }>();
	private clock = new PhoneClock();
	private closed = false;
	private refreshTimer: ReturnType<typeof setTimeout> | null = null;
	private ring: VideoRing | null = null;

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
		this.set({ stage: 'pairing', token: null, torch: null, rotation: 0 });
		this.requestToken();
	}

	private requestToken(): void {
		if (this.closed) return;
		if (this.refreshTimer) clearTimeout(this.refreshTimer);
		socketClient().emit('camlink:create', (a: any) => {
			if (this.closed || this.status.stage !== 'pairing') return;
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
		if (this.status.stage === 'pairing') this.requestToken();
	};

	private onJoined = async () => {
		if (this.closed || this.status.stage !== 'pairing') return;
		if (this.refreshTimer) clearTimeout(this.refreshTimer);
		this.set({ stage: 'connecting', token: null });
		const pc = new RTCPeerConnection(RTC_CONFIG);
		this.pc = pc;
		this.clock.reset();
		const video = pc.createDataChannel('video', { ordered: true });
		video.binaryType = 'arraybuffer';
		const asm = new Reassembler();
		video.onmessage = (e) => this.onVideoMessage(asm, e.data, performance.now());
		const ctl = pc.createDataChannel('ctl');
		this.ctl = ctl;
		ctl.onmessage = (e) => {
			try {
				this.onControl(JSON.parse(e.data));
			} catch (err) {
				// a malformed message is ignored
			}
		};
		pc.onconnectionstatechange = () => {
			if (pc !== this.pc) return;
			const s = pc.connectionState;
			if (s === 'connected') this.set({ stage: 'connected' });
			else if (s === 'failed' || s === 'disconnected' || s === 'closed') this.set({ stage: 'lost' });
		};
		try {
			await pc.setLocalDescription(await pc.createOffer());
			await waitIceComplete(pc);
			if (pc !== this.pc) return;
			socketClient().emit('camlink:signal', { kind: 'offer', sdp: pc.localDescription!.sdp });
		} catch (e) {
			this.set({ stage: 'lost' });
		}
	};

	private onSignal = async (data: any) => {
		const pc = this.pc;
		if (!pc || data?.kind !== 'answer' || pc.signalingState !== 'have-local-offer') return;
		try {
			await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
		} catch (e) {
			this.set({ stage: 'lost' });
		}
	};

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

	setTorch(on: boolean): void {
		this.sendControl({ type: 'torch', on });
	}

	private onVideoMessage(asm: Reassembler, buf: ArrayBuffer, now: number): void {
		const m = asm.push(buf, now);
		if (!m) return;
		if (m.kind === 'config') {
			this.ring?.setConfig(JSON.stringify(m.config));
			this.configure(m.config);
			return;
		}
		this.ring?.push(m.seq, m.key, m.tsUs, m.arrival, m.data);
		if (!this.decoder || this.decoder.state !== 'configured' || (this.waitKey && !m.key)) return;
		this.waitKey = false;
		this.arrivals.set(m.tsUs, { arrival: m.arrival, seq: m.seq });
		if (this.arrivals.size > 120) this.arrivals.delete(this.arrivals.keys().next().value as number);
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
			this.decoder = new (window as any).VideoDecoder({
				output: (frame: any) => this.onDecoded(frame),
				error: () => {
					// an errored decoder is closed; the next config makes a new one
					this.decoder = null;
					this.configKey = null;
					this.waitKey = true;
					this.sendControl({ type: 'keyframe' });
				},
			});
		}
		const conf: any = { codec: cfg.codec, optimizeForLatency: true };
		if (cfg.description) conf.description = fromB64(cfg.description);
		if (cfg.codedWidth) {
			conf.codedWidth = cfg.codedWidth;
			conf.codedHeight = cfg.codedHeight;
		}
		try {
			this.decoder.configure(conf);
		} catch (e) {
			this.set({ stage: 'error' });
			return;
		}
		this.configKey = key;
		// the key frame this config came with is next on the channel
		this.waitKey = true;
	}

	private onDecoded(frame: any): void {
		const meta = this.arrivals.get(frame.timestamp);
		this.arrivals.delete(frame.timestamp);
		if (this.closed || !meta || !this.onFrame) {
			frame.close();
			return;
		}
		this.onFrame(frame, this.clock.toLocal(frame.timestamp / 1000, meta.arrival), meta.seq);
	}

	private dropPeer(): void {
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
		// a new phone numbers its frames from 0 again
		this.ring?.clear();
	}

	close(): void {
		this.closed = true;
		if (this.refreshTimer) clearTimeout(this.refreshTimer);
		const socket = socketClient();
		socket.off('camlink:joined', this.onJoined);
		socket.off('camlink:signal', this.onSignal);
		socket.off('connect', this.onReconnect);
		this.dropPeer();
		this.onFrame = null;
		this.onStatus = null;
		this.onInfo = null;
		this.ring = null;
	}
}
