import { socketClient } from '../../socket/socketio';
import { codecCandidates, frameRotation, isAppleWebKit, packConfig, packFrame, targetBitrate, toB64 } from './wire';
import { RTC_CONFIG, waitIceComplete } from './signal';

/**
 * The phone side of the Kamera Timer's phone camera: camera -> WebCodecs encoder -> reliable
 * data channel -> desktop. No login and no brain here; the phone only films. Ported from the
 * measured camera-timer-proto experiment (iPhone Safari 60 fps and Android Chrome 30 fps, both
 * without a single lost frame on Wi-Fi).
 *
 * Frames keep their capture time: MediaStreamTrackProcessor where it exists (Chrome), otherwise
 * the preview's requestVideoFrameCallback captureTime (Safari).
 */

export type SenderStage = 'idle' | 'joining' | 'expired' | 'camera' | 'connecting' | 'connected' | 'lost' | 'error';
export type SenderError = 'unsupported' | 'permission' | 'camera' | 'encoder' | 'network';

export interface SenderStatus {
	stage: SenderStage;
	error: SenderError | null;
	torch: boolean | null; // null: the camera has no torch
	width: number;
	height: number;
	fps: number;
}

const WANT = { width: 1280, height: 720, fps: 60 };

export function phoneSenderSupported(): boolean {
	return (
		typeof window !== 'undefined' &&
		typeof (window as any).VideoEncoder !== 'undefined' &&
		typeof (window as any).VideoFrame !== 'undefined' &&
		typeof RTCPeerConnection !== 'undefined' &&
		!!navigator.mediaDevices?.getUserMedia
	);
}

// Camera controls reported to the desktop's admin log.
const CAMERA_KEYS = ['exposureMode', 'exposureTime', 'exposureCompensation', 'iso', 'focusMode', 'focusDistance', 'whiteBalanceMode', 'colorTemperature', 'zoom', 'torch', 'frameRate', 'width', 'height', 'facingMode'];

export class PhoneSender {
	status: SenderStatus = { stage: 'idle', error: null, torch: null, width: 0, height: 0, fps: 0 };
	onStatus: ((s: SenderStatus) => void) | null = null;

	private pc: RTCPeerConnection | null = null;
	private ctl: RTCDataChannel | null = null;
	private vdc: RTCDataChannel | null = null;
	private stream: MediaStream | null = null;
	private track: MediaStreamTrack | null = null;
	private preview: HTMLVideoElement | null = null;
	private wakeLock: any = null;
	private closed = false;
	private gen = 0;
	private apple = isAppleWebKit(navigator.userAgent, navigator.maxTouchPoints || 0);
	private labelled: number | null = null;
	private lastOrient = '';
	private fpsCount = 0;
	private fpsTimer: ReturnType<typeof setInterval> | null = null;
	private enc = {
		encoder: null as any,
		conf: null as any,
		codec: '',
		w: 0,
		h: 0,
		seq: 0,
		forceKey: true,
		sinceKey: 0,
		configuring: false,
		sentConfig: false,
		bitrate: 0,
		target: 0,
		lastPressureAt: 0,
		lastDropAt: 0,
		lastRaiseAt: 0,
	};

	private set(partial: Partial<SenderStatus>): void {
		this.status = { ...this.status, ...partial };
		this.onStatus?.(this.status);
	}

	private send(msg: Record<string, unknown>): void {
		if (this.ctl && this.ctl.readyState === 'open') this.ctl.send(JSON.stringify(msg));
	}

	async start(token: string, preview: HTMLVideoElement): Promise<void> {
		if (!phoneSenderSupported()) {
			this.set({ stage: 'error', error: 'unsupported' });
			return;
		}
		this.preview = preview;
		preview.muted = true;
		preview.playsInline = true;
		this.keepAwake();
		document.addEventListener('visibilitychange', this.onVisibility);
		window.addEventListener('resize', this.onTurn);
		screen.orientation?.addEventListener?.('change', this.onTurn);

		// The camera first: its permission prompt belongs to the tap on Start, and a phone that
		// cannot film should not take the desktop's QR.
		this.set({ stage: 'camera', error: null });
		try {
			await this.openCamera();
		} catch (e: any) {
			this.set({ stage: 'error', error: e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'permission' : 'camera' });
			return;
		}
		if (this.closed) return;

		this.set({ stage: 'joining' });
		const socket = socketClient();
		const answer: any = await new Promise((resolve) => {
			const timer = setTimeout(() => resolve({ error: 'failed' }), 10000);
			socket.emit('camlink:join', { token }, (a: any) => {
				clearTimeout(timer);
				resolve(a || { error: 'failed' });
			});
		});
		if (this.closed) return;
		if (!answer.ok) {
			this.set(answer.error === 'expired' ? { stage: 'expired' } : { stage: 'error', error: 'network' });
			return;
		}

		this.set({ stage: 'connecting' });
		const offer: string | null = await new Promise((resolve) => {
			const timer = setTimeout(() => {
				socket.off('camlink:signal', onSignal);
				resolve(null);
			}, 20000);
			const onSignal = (data: any) => {
				if (data?.kind !== 'offer') return;
				clearTimeout(timer);
				socket.off('camlink:signal', onSignal);
				resolve(data.sdp);
			};
			socket.on('camlink:signal', onSignal);
		});
		if (this.closed) return;
		if (!offer) {
			this.set({ stage: 'error', error: 'network' });
			return;
		}

		const pc = new RTCPeerConnection(RTC_CONFIG);
		this.pc = pc;
		pc.ondatachannel = (e) => {
			const ch = e.channel;
			if (ch.label === 'video') {
				ch.binaryType = 'arraybuffer';
				this.vdc = ch;
				ch.onopen = () => {
					this.enc.forceKey = true;
					this.enc.sentConfig = false;
				};
				return;
			}
			this.ctl = ch;
			ch.onopen = () => this.sendInfo();
			ch.onmessage = (ev) => {
				try {
					this.onCommand(JSON.parse(ev.data));
				} catch (err) {
					// a malformed command is ignored
				}
			};
		};
		pc.onconnectionstatechange = () => {
			const s = pc.connectionState;
			if (s === 'connected') this.set({ stage: 'connected' });
			else if (s === 'failed' || (s === 'disconnected' && this.status.stage === 'connected')) this.set({ stage: 'lost' });
		};
		try {
			await pc.setRemoteDescription({ type: 'offer', sdp: offer });
			await pc.setLocalDescription(await pc.createAnswer());
			await waitIceComplete(pc);
			socket.emit('camlink:signal', { kind: 'answer', sdp: pc.localDescription!.sdp });
		} catch (e) {
			this.set({ stage: 'error', error: 'network' });
			return;
		}
		this.startPump();
		this.fpsTimer = setInterval(() => {
			this.set({ fps: this.fpsCount });
			this.fpsCount = 0;
		}, 1000);
	}

	private async openCamera(): Promise<void> {
		const video: MediaTrackConstraints = {
			width: { ideal: WANT.width },
			height: { ideal: WANT.height },
			facingMode: { ideal: 'environment' },
		};
		// A frame-rate floor: with only an "ideal", iOS stretches exposure in dim light and the
		// camera falls to 31-37 fps (measured 2026-11-08). A steady rate matters more than a bright
		// picture; the desktop's dark warning offers the torch. A camera that cannot hold the floor
		// opens without it, then gets a floor at 80% of its own maximum (Android Chrome: 30 -> 24).
		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({
				video: { ...video, frameRate: { ideal: WANT.fps, min: Math.round(WANT.fps * 0.8) } },
				audio: false,
			});
		} catch (err: any) {
			if (err?.name !== 'OverconstrainedError' && err?.name !== 'ConstraintNotSatisfiedError') throw err;
			stream = await navigator.mediaDevices.getUserMedia({ video: { ...video, frameRate: { ideal: WANT.fps } }, audio: false });
			const t = stream.getVideoTracks()[0];
			const max = (t.getCapabilities?.() as any)?.frameRate?.max;
			if (max) {
				const f = Math.min(WANT.fps, Math.floor(max));
				try {
					await t.applyConstraints({ ...video, frameRate: { ideal: f, min: Math.round(f * 0.8) } });
				} catch (e) {
					// the camera keeps its own rate
				}
			}
		}
		if (this.closed) {
			stream.getTracks().forEach((t) => t.stop());
			return;
		}
		this.stream = stream;
		this.track = stream.getVideoTracks()[0];
		try {
			(this.track as any).contentHint = 'motion';
		} catch (e) {
			// a hint only
		}
		this.track.addEventListener('ended', () => {
			if (!this.closed) this.set({ stage: 'error', error: 'camera' });
		});
		const caps: any = this.track.getCapabilities?.() || {};
		const settings = this.track.getSettings();
		this.set({ torch: caps.torch ? false : null, width: settings.width || 0, height: settings.height || 0 });
		this.preview!.srcObject = stream;
		try {
			await this.preview!.play();
		} catch (e) {
			// a muted inline preview plays; frames come either way
		}
	}

	// ---------- encoding ----------

	private async pickConfig(w: number, h: number, bitrate: number): Promise<any> {
		const fps = this.track?.getSettings().frameRate || WANT.fps;
		for (const codec of codecCandidates(w, h, fps, this.apple)) {
			const conf: any = { codec, width: w, height: h, framerate: fps, bitrate, latencyMode: 'realtime', hardwareAcceleration: 'prefer-hardware' };
			if (codec.startsWith('avc1')) conf.avc = { format: 'avc' };
			try {
				if ((await (window as any).VideoEncoder.isConfigSupported(conf)).supported) return conf;
			} catch (e) {
				// next candidate
			}
		}
		return null;
	}

	private async ensureEncoder(w: number, h: number): Promise<void> {
		const enc = this.enc;
		if (enc.configuring) return;
		enc.configuring = true;
		try {
			if (enc.encoder && enc.encoder.state !== 'closed') enc.encoder.close();
			enc.encoder = null;
			const fps = this.track?.getSettings().frameRate || WANT.fps;
			const target = targetBitrate(w, h, fps);
			// Keep a bitrate the link already pushed down; a camera change is not a faster Wi-Fi.
			const bitrate = enc.bitrate && enc.bitrate < target ? enc.bitrate : target;
			const conf = await this.pickConfig(w, h, bitrate);
			if (!conf) {
				this.set({ stage: 'error', error: 'encoder' });
				return;
			}
			const encoder = new (window as any).VideoEncoder({
				output: (chunk: any, md: any) => this.onEncoded(chunk, md),
				error: () => {
					enc.encoder = null;
				},
			});
			encoder.configure(conf);
			Object.assign(enc, { encoder, conf, codec: conf.codec, w, h, forceKey: true, sentConfig: false, target, bitrate, lastRaiseAt: performance.now() });
			this.sendOrient(true);
		} finally {
			enc.configuring = false;
		}
	}

	// Same encoder, new bitrate; the next frame is a key frame and its decoder config reaches the
	// desktop in order, right before it.
	private setBitrate(b: number): void {
		const enc = this.enc;
		if (!enc.encoder || enc.encoder.state !== 'configured') return;
		enc.bitrate = Math.round(b);
		enc.conf = { ...enc.conf, bitrate: enc.bitrate };
		try {
			enc.encoder.configure(enc.conf);
		} catch (e) {
			return;
		}
		enc.forceKey = true;
	}

	private onEncoded(chunk: any, md: any): void {
		const vdc = this.vdc;
		const enc = this.enc;
		if (!vdc || vdc.readyState !== 'open') return;
		if (md?.decoderConfig) {
			const d = md.decoderConfig;
			vdc.send(packConfig({ codec: d.codec, codedWidth: d.codedWidth, codedHeight: d.codedHeight, description: d.description ? toB64(d.description) : null }));
			enc.sentConfig = true;
		} else if (!enc.sentConfig && chunk.type === 'key') {
			// A browser that never attaches a decoder config (VP8 needs none).
			vdc.send(packConfig({ codec: enc.codec, codedWidth: enc.w, codedHeight: enc.h }));
			enc.sentConfig = true;
		} else if (!enc.sentConfig) {
			return; // nothing decodable before the first config + key frame
		}
		const buf = new Uint8Array(chunk.byteLength);
		chunk.copyTo(buf);
		for (const m of packFrame(enc.seq++, chunk.type === 'key', chunk.timestamp, buf)) vdc.send(m);
	}

	private handleFrame(frame: any): void {
		this.fpsCount++;
		const enc = this.enc;
		const vdc = this.vdc;
		if (!vdc || vdc.readyState !== 'open') {
			frame.close();
			return;
		}
		const w = frame.displayWidth;
		const h = frame.displayHeight;
		if (!enc.encoder || enc.w !== w || enc.h !== h || enc.encoder.state !== 'configured') {
			this.ensureEncoder(w, h);
			frame.close();
			return;
		}
		if (frame.rotation !== undefined && frame.rotation !== null && Number(frame.rotation) !== this.labelled) {
			this.labelled = Number(frame.rotation);
			this.sendOrient(true);
		}
		// Back-pressure, before encoding so the decode chain never breaks. A timer needs every
		// frame more than low latency: past 1/4 s of queued video the bitrate steps down (at most
		// every 2 s, floor 1 Mbps) and the frame still goes; only past 1.5 s (a real stall) are
		// frames skipped. 5 s without pressure steps back up by 15%.
		const now = performance.now();
		if (enc.encoder.encodeQueueSize > 2) {
			frame.close();
			return;
		}
		const soft = Math.max(256 * 1024, enc.bitrate / 8 / 4);
		const hard = Math.max(1536 * 1024, (enc.bitrate / 8) * 1.5);
		const backlog = vdc.bufferedAmount;
		if (backlog > soft) {
			enc.lastPressureAt = now;
			if (now - enc.lastDropAt > 2000 && enc.bitrate > 1e6) {
				enc.lastDropAt = now;
				this.setBitrate(Math.max(1e6, enc.bitrate * 0.7));
			}
			if (backlog > hard) {
				frame.close();
				return;
			}
		}
		if (enc.bitrate < enc.target && now - enc.lastPressureAt > 5000 && now - enc.lastRaiseAt > 5000 && backlog < soft / 4) {
			enc.lastRaiseAt = now;
			this.setBitrate(Math.min(enc.target, enc.bitrate * 1.15));
		}
		const fps = this.track?.getSettings().frameRate || WANT.fps;
		const key = enc.forceKey || enc.sinceKey >= fps * 2;
		enc.encoder.encode(frame, { keyFrame: key });
		if (key) {
			enc.forceKey = false;
			enc.sinceKey = 0;
		} else {
			enc.sinceKey++;
		}
		frame.close();
	}

	private startPump(): void {
		const gen = ++this.gen;
		const track = this.track;
		if (!track) return;
		const W: any = window;
		if (typeof W.MediaStreamTrackProcessor === 'function') {
			const reader = new W.MediaStreamTrackProcessor({ track }).readable.getReader();
			(async () => {
				for (;;) {
					const { value: frame, done } = await reader.read();
					if (done) break;
					if (gen !== this.gen || this.closed) {
						frame.close();
						reader.cancel().catch(() => {});
						break;
					}
					this.handleFrame(frame);
				}
			})().catch(() => {});
			return;
		}
		const video = this.preview!;
		const onFrame = (now: number, md: any) => {
			if (gen !== this.gen || this.closed) return;
			video.requestVideoFrameCallback(onFrame);
			const ms = md.captureTime ?? md.mediaTime * 1000;
			if (typeof ms !== 'number') return;
			let frame: any;
			try {
				frame = new W.VideoFrame(video, { timestamp: Math.round(ms * 1000) });
			} catch (e) {
				return;
			}
			this.handleFrame(frame);
		};
		video.requestVideoFrameCallback(onFrame);
	}

	// ---------- which way up, torch, info ----------

	private screenAngle(): number {
		const a = screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : Number((window as any).orientation) || 0;
		return ((a % 360) + 360) % 360;
	}

	private sendOrient(force = false): void {
		const rotation = frameRotation(this.labelled, this.apple, this.enc.w, this.enc.h, this.screenAngle());
		const key = String(rotation);
		if (!force && key === this.lastOrient) return;
		this.lastOrient = key;
		this.send({ type: 'orient', rotation });
	}

	private onTurn = () => {
		this.sendOrient();
		// some iOS versions report the new angle late
		setTimeout(() => this.sendOrient(), 300);
	};

	private sendInfo(): void {
		const s: any = this.track?.getSettings() || {};
		// Which exposure and focus controls this camera offers (a short exposure against motion
		// blur needs exposureMode 'manual' + exposureTime); the admin log keeps the answer.
		const caps: any = this.track?.getCapabilities?.() || {};
		const pick = (o: any) => {
			const out: Record<string, unknown> = {};
			for (const k of CAMERA_KEYS) if (o[k] !== undefined) out[k] = o[k];
			return out;
		};
		this.send({ type: 'info', torch: this.status.torch, width: s.width, height: s.height, fps: s.frameRate, ua: navigator.userAgent, settings: pick(s), caps: pick(caps) });
		this.sendOrient(true);
	}

	async setTorch(on: boolean): Promise<void> {
		if (!this.track || this.status.torch === null) return;
		try {
			await this.track.applyConstraints({ advanced: [{ torch: on } as any] });
			this.set({ torch: on });
		} catch (e) {
			// keeps the old state
		}
		this.send({ type: 'torch', on: this.status.torch });
	}

	private onCommand(msg: any): void {
		if (msg?.type === 'torch') this.setTorch(!!msg.on);
		else if (msg?.type === 'keyframe') this.enc.forceKey = true;
	}

	private async keepAwake(): Promise<void> {
		try {
			this.wakeLock = await (navigator as any).wakeLock?.request('screen');
		} catch (e) {
			// the screen may dim; the stream keeps going while the page is visible
		}
	}

	private onVisibility = () => {
		if (document.visibilityState === 'visible') this.keepAwake();
	};

	close(): void {
		this.closed = true;
		this.gen++;
		if (this.fpsTimer) clearInterval(this.fpsTimer);
		document.removeEventListener('visibilitychange', this.onVisibility);
		window.removeEventListener('resize', this.onTurn);
		screen.orientation?.removeEventListener?.('change', this.onTurn);
		try {
			if (this.enc.encoder && this.enc.encoder.state !== 'closed') this.enc.encoder.close();
		} catch (e) {
			// closing anyway
		}
		this.pc?.close();
		this.stream?.getTracks().forEach((t) => t.stop());
		if (this.preview) this.preview.srcObject = null;
		try {
			this.wakeLock?.release();
		} catch (e) {
			// released with the page anyway
		}
		this.onStatus = null;
	}
}

