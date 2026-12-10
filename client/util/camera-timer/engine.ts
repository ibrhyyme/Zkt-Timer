import { CameraTimerManifest, cameraBrainUrl } from './availability';
import { BrainSnap, cameraWarnings, CameraWarning, DEFAULT_STOP_MS, meanLuma, PadEvent } from './decision';
import { PhoneReceiver, ReceiverStatus } from './phone/receiver';

/**
 * The Kamera Timer's moving parts on the page: the camera stream, the brain worker and the
 * frame pump between them. The brain itself (hand model + pad timer) is a private worker the
 * server hands out (availability.ts); this file only knows its messages:
 *
 *   to brain:   init | frame { t, id, frame: VideoFrame, w, h } | reset
 *   from brain: ready { delegate, config } | result { t, id, ms, hands, events, snap, nextMs }
 *               | error { message, fatal }
 *
 * Two sources: the computer's own camera (getUserMedia, frames from requestVideoFrameCallback)
 * or a phone paired by QR (phone/receiver.ts: decoded VideoFrames with the phone's capture
 * time). The brain cannot tell them apart.
 *
 * Every frame goes with its CAPTURE time (requestVideoFrameCallback), so a slow model or a
 * busy page delays a decision but never changes a measured time. While the brain is busy,
 * newer frames are skipped; between results the brain says how soon it wants the next one
 * (nextMs: a few frames a second while nothing can happen, every frame while the hands are on
 * the pads). Nothing is sent while the tab is hidden.
 */

export type EngineStage = 'off' | 'starting' | 'loading' | 'running' | 'error';
export type EngineError = 'unsupported' | 'permission' | 'not_found' | 'in_use' | 'camera' | 'brain' | 'phone_lost';
export type EngineSource = 'local' | 'phone';

export interface EngineStatus {
	stage: EngineStage;
	error: EngineError | null;
	source: EngineSource;
	/** The phone link while the source is a phone: pairing QR, torch, which way up. */
	phone: ReceiverStatus | null;
	/** The camera in use, and the ones to pick from (labels only exist after permission). */
	deviceId: string | null;
	cameras: { deviceId: string; label: string }[];
	width: number;
	height: number;
	cameraFps: number;
	modelMs: number;
	delegate: string | null;
	warnings: CameraWarning[];
	/** The pad timer's state from the latest result. */
	padState: BrainSnap['state'] | null;
}

export interface BrainResult {
	t: number;
	id: number;
	ms: number;
	hands: number[][];
	events: PadEvent[];
	snap: BrainSnap;
	nextMs: number;
	/** The brain's cube check on this frame, when its pad timer asked for one (slap stop). */
	cube?: unknown;
}

const MODEL_WIDTH = 640;
// Half a 60 fps frame: a frame landing a hair early for the pace still goes.
const PACE_SLACK_MS = 8;
// A brain that has not answered a frame in this long is stuck (GPU lost, worker crashed). The
// brain compiles its shaders before it says ready, so a first frame is not slower than the rest;
// a result arriving after all lifts the error again.
const STALL_MS = 5000;
const STATS_EVERY_MS = 1000;
const BRIGHTNESS_EVERY_MS = 2000;
// The admin log keeps the last minute of frames, enough for one attempt with its run-up.
const LOG_WINDOW_MS = 60000;
const CAMERA_STORAGE_KEY = 'zkt_camera_timer_camera';

export function cameraTimerSupported(): boolean {
	return (
		typeof window !== 'undefined' &&
		typeof Worker !== 'undefined' &&
		typeof (window as any).VideoFrame !== 'undefined' &&
		typeof HTMLVideoElement !== 'undefined' &&
		'requestVideoFrameCallback' in HTMLVideoElement.prototype &&
		!!navigator.mediaDevices?.getUserMedia
	);
}

function readStoredCamera(): string | null {
	try {
		return window.localStorage.getItem(CAMERA_STORAGE_KEY);
	} catch (e) {
		return null;
	}
}

function storeCamera(label: string): void {
	try {
		window.localStorage.setItem(CAMERA_STORAGE_KEY, label);
	} catch (e) {
		// a convenience only
	}
}

function errorFromMedia(e: any): EngineError {
	switch (e?.name) {
		case 'NotAllowedError':
		case 'SecurityError':
			return 'permission';
		case 'NotFoundError':
		case 'OverconstrainedError':
			return 'not_found';
		case 'NotReadableError':
		case 'AbortError':
			return 'in_use';
		default:
			return 'camera';
	}
}

export const INITIAL_STATUS: EngineStatus = {
	stage: 'off',
	error: null,
	source: 'local',
	phone: null,
	deviceId: null,
	cameras: [],
	width: 0,
	height: 0,
	cameraFps: 0,
	modelMs: 0,
	delegate: null,
	warnings: [],
	padState: null,
};

export class CameraTimerEngine {
	status: EngineStatus = INITIAL_STATUS;
	/** Latest hands and pad timer readout, for the overlay (read per animation frame, no React). */
	latest: { seq: number; hands: number[][]; snap: BrainSnap | null } = { seq: 0, hands: [], snap: null };
	/** Capture time of the brain start that began the running solve; its stop must match it. */
	solveStartT: number | null = null;
	leaveFar = 0.5;
	/** The brain's stop confirmation in ms (pad timer stopMs), for the hold ring. */
	stopMs = DEFAULT_STOP_MS;

	onResult: ((r: BrainResult) => void) | null = null;

	private manifest: CameraTimerManifest;
	private video: HTMLVideoElement | null = null;
	private stream: MediaStream | null = null;
	private worker: Worker | null = null;
	private receiver: PhoneReceiver | null = null;
	private recordVideo = false;
	private generator: any = null;
	private genWriter: any = null;
	private genStream: MediaStream | null = null;
	private listeners = new Set<() => void>();
	private closed = false;
	private openSeq = 0;
	private ready = false;
	private busy = false;
	private sentAt = 0;
	private stalled = false;
	private lastT = -Infinity;
	private lastSentT = -Infinity;
	private nextMs = 0;
	private hidden = false;
	private readyAt = 0;
	/** When the current picture started (a camera opened, a phone connected): warnings settle from here. */
	private liveAt = 0;
	private lastHandsAt: number | null = null;
	private cameraTimes: number[] = [];
	private modelMs = 0;
	private statsTimer: ReturnType<typeof setInterval> | null = null;
	private lastBrightnessAt = 0;
	private brightness: number | null = null;
	private lumaCanvas: HTMLCanvasElement | null = null;
	private log: { frames: [number, number, number, number[][], unknown?][]; events: (PadEvent & { kind?: string })[]; notes: any[] } = {
		frames: [],
		events: [],
		notes: [],
	};

	constructor(manifest: CameraTimerManifest) {
		this.manifest = manifest;
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	private setStatus(partial: Partial<EngineStatus>): void {
		let changed = false;
		for (const key of Object.keys(partial) as (keyof EngineStatus)[]) {
			const a = this.status[key] as any;
			const b = partial[key] as any;
			if (Array.isArray(a) && Array.isArray(b) ? a.join('|') !== b.join('|') : a !== b) {
				changed = true;
				break;
			}
		}
		if (!changed) return;
		this.status = { ...this.status, ...partial };
		this.listeners.forEach((l) => l());
	}

	/** Opens the camera (the stored one, or `deviceId`) and starts the brain once. */
	async open(video: HTMLVideoElement, deviceId?: string): Promise<void> {
		if (this.closed) return;
		if (!cameraTimerSupported()) {
			this.setStatus({ stage: 'error', error: 'unsupported' });
			return;
		}
		const seq = ++this.openSeq;
		this.video = video;
		video.muted = true;
		video.playsInline = true;
		this.stopPhone();
		this.setStatus({ stage: 'starting', error: null, source: 'local', phone: null });

		this.stopStream();
		let stream: MediaStream;
		try {
			const wanted = deviceId ?? (await this.storedDeviceId());
			const constraints: MediaTrackConstraints = {
				width: { ideal: 1280 },
				height: { ideal: 720 },
				frameRate: { ideal: 60 },
			};
			if (wanted) constraints.deviceId = { exact: wanted };
			try {
				stream = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
			} catch (e: any) {
				// A stored camera that is gone: fall back to any camera rather than fail.
				if (!deviceId && wanted && (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError')) {
					delete constraints.deviceId;
					stream = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
				} else {
					throw e;
				}
			}
		} catch (e) {
			if (seq === this.openSeq) this.setStatus({ stage: 'error', error: errorFromMedia(e) });
			return;
		}
		if (this.closed || seq !== this.openSeq) {
			stream.getTracks().forEach((t) => t.stop());
			return;
		}

		this.stream = stream;
		const track = stream.getVideoTracks()[0];
		const settings = track.getSettings();
		if (track.label) storeCamera(track.label);
		track.addEventListener('ended', () => {
			if (this.stream === stream) this.setStatus({ stage: 'error', error: 'camera' });
		});
		video.srcObject = stream;
		try {
			await video.play();
		} catch (e) {
			// autoplay of a muted stream does not fail in practice; frames still arrive
		}
		this.cameraTimes = [];
		this.liveAt = performance.now();
		this.setStatus({
			deviceId: settings.deviceId || null,
			width: settings.width || video.videoWidth || 0,
			height: settings.height || video.videoHeight || 0,
			stage: this.ready ? 'running' : 'loading',
		});
		this.refreshCameraList();
		this.note('camera', { label: track.label, width: settings.width, height: settings.height, frameRate: settings.frameRate });

		// Another camera (or the same one reopened) sees the table from elsewhere: the pads the
		// brain learnt no longer apply.
		if (this.ready) this.reset();
		this.startBrain();
		this.pump(video, stream);
		if (!this.statsTimer) this.statsTimer = setInterval(() => this.tickStats(), STATS_EVERY_MS);
	}

	/**
	 * Pairs a phone by QR and takes its camera instead of this computer's. The brain starts
	 * loading during the pairing; the picture goes into a MediaStreamTrackGenerator shown by the
	 * same video element (drawing every frame into a canvas grows Chromium's GPU memory).
	 */
	openPhone(video: HTMLVideoElement): void {
		if (this.closed) return;
		++this.openSeq;
		this.stopStream();
		this.stopPhone();
		this.video = video;
		video.muted = true;
		video.playsInline = true;
		const W: any = window;
		this.generator = new W.MediaStreamTrackGenerator({ kind: 'video' });
		this.genWriter = this.generator.writable.getWriter();
		this.genStream = new MediaStream([this.generator]);
		this.cameraTimes = [];
		const receiver = new PhoneReceiver();
		this.receiver = receiver;
		receiver.onStatus = (s) => {
			if (this.receiver !== receiver) return;
			if (s.stage === 'lost' || s.stage === 'error') {
				this.note('phone_lost', { stage: s.stage });
				this.setStatus({ phone: s, stage: 'error', error: 'phone_lost' });
			} else if (s.stage === 'pairing' || s.stage === 'connecting') {
				this.setStatus({ phone: s, stage: 'starting', error: null });
			} else {
				this.setStatus({ phone: s });
			}
		};
		receiver.onFrame = (frame, t, id) => this.onPhoneFrame(receiver, frame, t, id);
		receiver.onInfo = (info) => this.note('phone_info', { info });
		receiver.recordVideo(this.recordVideo ? LOG_WINDOW_MS : 0);
		this.setStatus({ stage: 'starting', error: null, source: 'phone', phone: receiver.status, deviceId: null, cameras: [] });
		receiver.start();
		this.startBrain();
		if (!this.statsTimer) this.statsTimer = setInterval(() => this.tickStats(), STATS_EVERY_MS);
	}

	/** A new QR for the phone, after the link was lost. */
	repairPhone(): void {
		if (!this.receiver) return;
		// The phone may come back at another angle: the pads the brain learnt no longer apply.
		if (this.ready) this.reset();
		this.receiver.repair();
	}

	/** Admins: keep the phone's last minute of video next to the log (never leaves this computer). */
	setRecordVideo(on: boolean): void {
		this.recordVideo = on;
		this.receiver?.recordVideo(on ? LOG_WINDOW_MS : 0);
	}

	/** The phone's last minute of encoded video (phone/video_ring.ts), null without one. */
	exportVideo(): Blob | null {
		const bytes = this.receiver?.exportVideo();
		return bytes ? new Blob([bytes as BlobPart], { type: 'application/octet-stream' }) : null;
	}

	setPhoneTorch(on: boolean): void {
		this.receiver?.setTorch(on);
	}

	/** The video element moved (the camera panel came or went): show the picture in the new one. */
	attachVideo(video: HTMLVideoElement): void {
		if (this.status.source === 'phone') {
			this.video = video;
			video.muted = true;
			video.playsInline = true;
			if (this.genStream && this.status.width) {
				video.srcObject = this.genStream;
				video.play().catch(() => {});
			}
			return;
		}
		this.open(video, this.status.deviceId || undefined);
	}

	private onPhoneFrame(receiver: PhoneReceiver, frame: any, t: number, id: number): void {
		if (this.closed || this.receiver !== receiver) {
			frame.close();
			return;
		}
		const now = performance.now();
		this.cameraTimes.push(t / 1000);
		if (this.cameraTimes.length > 31) this.cameraTimes.shift();
		if (frame.displayWidth !== this.status.width || frame.displayHeight !== this.status.height) {
			this.setStatus({ width: frame.displayWidth, height: frame.displayHeight });
			this.note('camera', { source: 'phone', width: frame.displayWidth, height: frame.displayHeight });
		}
		if (this.status.stage === 'starting' && receiver.status.stage === 'connected') {
			this.liveAt = now;
			this.lastHandsAt = null;
			this.setStatus({ stage: this.ready ? 'running' : 'loading' });
		}
		if (now - this.lastBrightnessAt > BRIGHTNESS_EVERY_MS) {
			this.lastBrightnessAt = now;
			this.sampleBrightness(frame);
		}
		this.offer(now, t, id, () => frame.clone());
		const video = this.video;
		if (video && this.genStream && video.srcObject !== this.genStream) {
			video.srcObject = this.genStream;
			video.play().catch(() => {});
		}
		if (this.genWriter) this.genWriter.write(frame).catch(() => frame.close());
		else frame.close();
	}

	private stopPhone(): void {
		if (this.receiver) {
			this.receiver.close();
			this.receiver = null;
		}
		if (this.generator) {
			try {
				this.genWriter?.close();
			} catch (e) {
				// closing anyway
			}
			this.generator.stop?.();
		}
		this.generator = null;
		this.genWriter = null;
		if (this.video && this.genStream && this.video.srcObject === this.genStream) this.video.srcObject = null;
		this.genStream = null;
	}

	private async storedDeviceId(): Promise<string | null> {
		const label = readStoredCamera();
		if (!label) return null;
		try {
			const devices = await navigator.mediaDevices.enumerateDevices();
			const match = devices.find((d) => d.kind === 'videoinput' && d.label === label);
			return match ? match.deviceId : null;
		} catch (e) {
			return null;
		}
	}

	private async refreshCameraList(): Promise<void> {
		try {
			const devices = await navigator.mediaDevices.enumerateDevices();
			const cameras = devices
				.filter((d) => d.kind === 'videoinput' && d.deviceId)
				.map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }));
			if (!this.closed) this.setStatus({ cameras });
		} catch (e) {
			// the list is a convenience
		}
	}

	private startBrain(): void {
		if (this.worker) return;
		let worker: Worker;
		try {
			worker = new Worker(cameraBrainUrl(this.manifest));
		} catch (e) {
			this.setStatus({ stage: 'error', error: 'brain' });
			return;
		}
		this.worker = worker;
		worker.onmessage = (e: MessageEvent) => this.onBrainMessage(e.data);
		worker.onerror = () => {
			if (!this.ready) this.setStatus({ stage: 'error', error: 'brain' });
		};
		worker.postMessage({ type: 'init' });
	}

	private onBrainMessage(m: any): void {
		if (this.closed || !m) return;
		if (m.type === 'ready') {
			this.ready = true;
			this.readyAt = performance.now();
			if (m.config && typeof m.config.leaveFar === 'number') this.leaveFar = m.config.leaveFar;
			if (m.config && typeof m.config.stopMs === 'number') this.stopMs = m.config.stopMs;
			this.note('ready', { delegate: m.delegate });
			const live = this.stream || (this.receiver && this.receiver.status.stage === 'connected' && this.status.width);
			this.setStatus({ stage: live ? 'running' : this.status.stage === 'starting' ? 'starting' : 'loading', delegate: m.delegate || null });
			return;
		}
		if (m.type === 'error') {
			this.note('error', { message: m.message, fatal: !!m.fatal });
			if (m.fatal) this.setStatus({ stage: 'error', error: 'brain' });
			return;
		}
		if (m.type !== 'result') return;

		this.busy = false;
		if (this.stalled) {
			this.stalled = false;
			this.note('recovered', {});
			if (this.status.error === 'brain') this.setStatus({ stage: 'running', error: null });
		}
		const r = m as BrainResult;
		this.nextMs = Math.max(0, Number(r.nextMs) || 0);
		this.modelMs = this.modelMs ? this.modelMs * 0.9 + r.ms * 0.1 : r.ms;
		if (r.hands.length) this.lastHandsAt = performance.now();
		this.latest = { seq: this.latest.seq + 1, hands: r.hands, snap: r.snap };

		const row: [number, number, number, number[][], unknown?] = [Math.round(r.t * 1000) / 1000, r.id, Math.round(r.ms * 10) / 10, r.hands];
		if (r.cube !== undefined) row.push(r.cube);
		this.log.frames.push(row);
		for (const ev of r.events) this.log.events.push(ev);
		this.trimLog(r.t);

		if (r.snap.state !== this.status.padState) this.setStatus({ padState: r.snap.state });
		this.onResult?.(r);
	}

	private pump(video: HTMLVideoElement, stream: MediaStream): void {
		const onFrame = (now: number, md: any) => {
			if (this.closed || this.stream !== stream) return;
			video.requestVideoFrameCallback(onFrame);

			if (typeof md.mediaTime === 'number') {
				this.cameraTimes.push(md.mediaTime);
				if (this.cameraTimes.length > 31) this.cameraTimes.shift();
			}
			if (now - this.lastBrightnessAt > BRIGHTNESS_EVERY_MS) {
				this.lastBrightnessAt = now;
				this.sampleBrightness(video);
			}

			// Capture time, on the performance.now() clock; receive time or the callback time
			// for sources that do not report one.
			const t: number = md.captureTime ?? md.receiveTime ?? now;
			this.offer(now, t, md.presentedFrames, () => {
				try {
					return new (window as any).VideoFrame(video, { timestamp: Math.round(t * 1000) });
				} catch (e) {
					return null; // no decodable frame yet
				}
			});
		};
		video.requestVideoFrameCallback(onFrame);
	}

	/** Hands a frame to the brain if it is free and wants one this soon; skips it otherwise. */
	private offer(now: number, t: number, id: number, makeFrame: () => any): void {
		if (!this.ready || !this.worker || this.hidden || !(t > this.lastT)) return;
		if (this.busy) {
			if (!this.stalled && now - this.sentAt > STALL_MS) {
				this.stalled = true;
				this.note('stall', {});
				this.setStatus({ stage: 'error', error: 'brain' });
			}
			return;
		}
		if (t - this.lastSentT < this.nextMs - PACE_SLACK_MS) return;
		const frame = makeFrame();
		if (!frame) return;
		this.busy = true;
		this.sentAt = now;
		this.lastT = t;
		this.lastSentT = t;
		const w = Math.min(MODEL_WIDTH, frame.displayWidth);
		const h = Math.round((frame.displayHeight * w) / frame.displayWidth);
		this.worker.postMessage({ type: 'frame', t, id, frame, w, h }, [frame]);
	}

	private sampleBrightness(video: CanvasImageSource): void {
		try {
			if (!this.lumaCanvas) {
				this.lumaCanvas = document.createElement('canvas');
				this.lumaCanvas.width = 32;
				this.lumaCanvas.height = 18;
			}
			const ctx = this.lumaCanvas.getContext('2d', { willReadFrequently: true } as any) as CanvasRenderingContext2D | null;
			if (!ctx) return;
			ctx.drawImage(video, 0, 0, 32, 18);
			this.brightness = meanLuma(ctx.getImageData(0, 0, 32, 18).data);
		} catch (e) {
			// a warning only
		}
	}

	private tickStats(): void {
		if (this.closed) return;
		const ts = this.cameraTimes;
		let cameraFps = 0;
		if (ts.length > 5) {
			const span = ts[ts.length - 1] - ts[0];
			if (span > 0) cameraFps = (ts.length - 1) / span;
		}
		const now = performance.now();
		const warnings = this.ready
			? cameraWarnings({
					cameraFps,
					width: this.status.width,
					height: this.status.height,
					brightness: this.brightness,
					modelMs: this.modelMs,
					sinceHandsMs: this.lastHandsAt === null ? null : now - this.lastHandsAt,
					runningMs: now - Math.max(this.readyAt, this.liveAt),
			  })
			: [];
		this.setStatus({
			// Floor, not round: the warning fires below QUALITY.minFps, so 23.6 must read as 23.
			cameraFps: Math.floor(cameraFps),
			modelMs: Math.round(this.modelMs),
			warnings,
		});
	}

	/** Back to idle: the next attempt needs both hands on the pads again (inspection began). */
	reset(): void {
		this.worker?.postMessage({ type: 'reset' });
		this.note('reset', {});
	}

	/** The tab went to the background or came back. Nothing is sent while hidden. */
	setHidden(hidden: boolean): void {
		if (this.hidden === hidden) return;
		this.hidden = hidden;
		this.note(hidden ? 'hidden' : 'visible', {});
		// Whatever the brain held from before the pause is stale; a solve in progress keeps going.
		if (!hidden && this.latest.snap && this.latest.snap.state !== 'solving') this.reset();
	}

	/** Records a timer decision in the admin log, next to the frames that caused it. */
	note(kind: string, data: Record<string, unknown>): void {
		this.log.notes.push({ kind, at: Math.round(performance.now()), ...data });
		if (this.log.notes.length > 500) this.log.notes.shift();
	}

	private trimLog(t: number): void {
		const floor = t - LOG_WINDOW_MS;
		const frames = this.log.frames;
		let drop = 0;
		while (drop < frames.length && frames[drop][0] < floor) drop++;
		if (drop) frames.splice(0, drop);
		const events = this.log.events;
		let dropE = 0;
		while (dropE < events.length && events[dropE].t < floor) dropE++;
		if (dropE) events.splice(0, dropE);
	}

	/** The last minute as a file, for admins to send when the timer got something wrong. */
	exportLog(): Blob {
		const body = {
			format: 'zkt-camlive-v1',
			createdAt: new Date().toISOString(),
			timeOrigin: performance.timeOrigin,
			brain: this.manifest.brain,
			mediapipe: this.manifest.mediapipe,
			userAgent: navigator.userAgent,
			source: this.status.source,
			camera: { width: this.status.width, height: this.status.height, fps: this.status.cameraFps },
			delegate: this.status.delegate,
			// [captureTime ms, frame number, model ms, hands (flat x,y,z * 21 each), cube check?]
			// The phone's video of the same minute is a separate file (frame number = its seq).
			frames: this.log.frames,
			events: this.log.events,
			notes: this.log.notes,
		};
		return new Blob([JSON.stringify(body)], { type: 'application/json' });
	}

	private stopStream(): void {
		if (this.stream) {
			this.stream.getTracks().forEach((t) => t.stop());
			this.stream = null;
		}
		if (this.video) this.video.srcObject = null;
	}

	close(): void {
		this.closed = true;
		this.openSeq++;
		this.stopStream();
		this.stopPhone();
		this.worker?.terminate();
		this.worker = null;
		if (this.statsTimer) clearInterval(this.statsTimer);
		this.statsTimer = null;
		this.onResult = null;
		this.listeners.clear();
	}
}
