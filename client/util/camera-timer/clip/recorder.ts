import type { BrainResult } from '../engine';
import type { WireDecoderConfig } from '../phone/wire';
import type { ClipError, ClipMessage, ClipReply } from './messages';
import type { ClipTap } from './tap';
import { clipDay, clipName } from './names';

/**
 * One video per saved solve, in a folder of this computer the user picked. This is the page's
 * half: it follows the brain's results and the timer, and tells the worker (worker-entry.ts)
 * when a solve began, ended and was saved. A clip runs from just before the hands settled on the
 * pads until a second after the stop. An attempt the timer does not save leaves no file.
 *
 * The timer never waits for any of this. The tap methods do no work beyond a message to the
 * worker, and none of them throws: when something breaks, the solve in progress has no clip, the
 * recorder says so and starts over with a new worker before the next one.
 */

/** Before the hands settled, and at most this long before the lift when they rested for long. */
const BEFORE_PADS_MS = 500;
const MAX_LEAD_MS = 5000;
// The save follows the stop within a few frames. Nothing by then: the attempt was dropped.
const SAVE_WAIT_MS = 5000;
// The camera is encoded only around a solve; without a brain result for this long it is not needed.
const CAPTURE_IDLE_MS = 2000;
// Broken this many times without a clip saved in between, the recorder gives up.
const MAX_FAILURES = 3;

export interface SavedSolve {
	started_at?: number | string | Date | null;
	time: number;
	raw_time?: number | null;
	dnf?: boolean | null;
	plus_two?: boolean | null;
}

interface Attempt {
	id: number;
	startedAt: number;
	saved: boolean;
	timer: ReturnType<typeof setTimeout> | null;
}

export function clipsSupported(): boolean {
	return (
		typeof window !== 'undefined' &&
		typeof Worker !== 'undefined' &&
		typeof (window as any).showDirectoryPicker === 'function' &&
		typeof (window as any).VideoEncoder === 'function' &&
		typeof (window as any).MediaStreamTrackProcessor === 'function'
	);
}

function createWorker(): Worker {
	const v = (window as any).__ASSET_VERSION__ || '';
	return new Worker('/dist/camera-clip-worker.js' + (v ? '?v=' + v : ''));
}

export class ClipRecorder implements ClipTap {
	onSaved: ((name: string) => void) | null = null;
	onError: ((error: ClipError) => void) | null = null;
	/** Degrees the picture has to turn to stand upright (a phone held the other way round). */
	rotation = 0;

	/** Null between a failure and the new start. */
	private worker: Worker | null = null;
	private failures = 0;
	private stream: MediaStream | null = null;
	private config: WireDecoderConfig | null = null;
	private capturing = false;
	private captureTimer: ReturnType<typeof setInterval> | null = null;
	private lastResultAt = 0;
	/** Capture time the hands settled on the pads, while they are there. */
	private restT: number | null = null;
	private timerStartedAt: number | null = null;
	private attempts = new Map<number, Attempt>();
	private nextId = 1;
	private off = false;

	constructor(
		private dir: FileSystemDirectoryHandle,
		private makeWorker: () => Worker = createWorker
	) {
		this.start();
	}

	private start(): void {
		const worker = this.makeWorker();
		this.worker = worker;
		worker.onmessage = (e: MessageEvent<ClipReply>) => {
			if (this.worker === worker) this.guard(() => this.onReply(e.data));
		};
		worker.onerror = () => {
			if (this.worker === worker) this.fail();
		};
		this.send({ type: 'folder', dir: this.dir });
		if (this.config) this.send({ type: 'config', config: this.config });
	}

	private send(m: ClipMessage, transfer: Transferable[] = []): void {
		this.worker?.postMessage(m, transfer);
	}

	private guard(work: () => void): void {
		if (this.off) return;
		try {
			work();
		} catch (e) {
			this.fail();
		}
	}

	private fail(): void {
		const report = this.onError;
		this.release();
		const over = ++this.failures >= MAX_FAILURES;
		if (over) this.close();
		try {
			report?.(over ? 'stopped' : 'write');
		} catch (e) {
			// the recorder goes on, or is off, either way
		}
	}

	/** Lets the worker go: it still writes what is saved, and drops an unfinished solve. */
	private release(): void {
		if (this.captureTimer) clearInterval(this.captureTimer);
		this.captureTimer = null;
		this.capturing = false;
		this.attempts.forEach((a) => a.timer && clearTimeout(a.timer));
		this.attempts.clear();
		const worker = this.worker;
		this.worker = null;
		try {
			worker?.postMessage({ type: 'close' });
		} catch (e) {
			worker?.terminate();
		}
	}

	// ---------- from the engine ----------

	localStream(stream: MediaStream | null): void {
		this.guard(() => {
			this.stopCapture();
			this.stream = stream;
			this.restT = null;
		});
	}

	phoneConfig(config: WireDecoderConfig): void {
		this.guard(() => {
			this.config = config;
			this.send({ type: 'config', config });
		});
	}

	phoneFrame(seq: number, key: boolean, tsUs: number, data: Uint8Array): void {
		this.guard(() => this.send({ type: 'packet', seq, key, tsUs, data }));
	}

	phoneReset(): void {
		this.guard(() => {
			this.restT = null;
			this.config = null;
			this.send({ type: 'reset' });
		});
	}

	result(r: BrainResult): void {
		this.guard(() => {
			this.lastResultAt = performance.now();
			const { state, armMs } = r.snap;
			if (!this.worker && state !== 'solving') this.start();
			// The engine has already acted on this result, so a start in it that the timer took
			// has been through timerStarted.
			const startedAt = this.timerStartedAt;
			this.timerStartedAt = null;
			for (const ev of r.events) {
				if (ev.type === 'start' && startedAt !== null) this.solveStarted(startedAt, ev.t, ev.frame);
			}
			if (state === 'ready' || armMs > 0) this.restT ??= r.t - armMs;
			else this.restT = null;
			if (!this.stream) return;
			if (this.restT !== null || this.attempts.size) this.startCapture();
			else this.stopCapture();
		});
	}

	// ---------- from the timer ----------

	/** startTimerEvent. The brain result that started the timer follows. */
	timerStarted(startedAt: number): void {
		this.guard(() => {
			this.timerStartedAt = startedAt;
		});
	}

	/** The running solve ended, by whatever input. Saved or not is known a moment later. */
	timerEnded(): void {
		this.guard(() => {
			this.timerStartedAt = null;
			this.attempts.forEach((a) => {
				if (a.saved || a.timer) return;
				this.send({ type: 'end', id: a.id });
				a.timer = setTimeout(() => {
					this.guard(() => {
						this.send({ type: 'discard', id: a.id });
						this.attempts.delete(a.id);
					});
				}, SAVE_WAIT_MS);
			});
		});
	}

	/** solveSavedEvent. */
	solveSaved(solve: SavedSolve): void {
		this.guard(() => {
			const startedAt = Number(new Date(solve.started_at as any));
			this.attempts.forEach((a) => {
				if (a.saved || a.startedAt !== startedAt) return;
				if (a.timer) clearTimeout(a.timer);
				a.saved = true;
				this.send({ type: 'save', id: a.id, day: clipDay(startedAt), name: clipName(solve) });
			});
		});
	}

	private solveStarted(startedAt: number, t: number, frame: number): void {
		if (!this.worker) return;
		const id = this.nextId++;
		this.attempts.set(id, { id, startedAt, saved: false, timer: null });
		const rest = this.restT === null ? 0 : t - this.restT;
		this.send({
			type: 'start',
			id,
			seq: this.stream ? null : frame,
			epoch: Date.now() - performance.now() + t,
			leadMs: Math.min(MAX_LEAD_MS, Math.max(0, rest) + BEFORE_PADS_MS),
			rotation: this.stream ? 0 : this.rotation,
		});
	}

	// ---------- the computer's camera ----------

	private startCapture(): void {
		if (this.capturing || !this.worker) return;
		const track = this.stream!.getVideoTracks()[0];
		if (!track || track.readyState !== 'live') return;
		const { readable } = new (window as any).MediaStreamTrackProcessor({ track, maxBufferSize: 4 });
		this.send({ type: 'capture', readable, fps: track.getSettings().frameRate || 30 }, [readable]);
		this.capturing = true;
		// A hidden tab gives the brain no frames, so no result comes to stop the encoder.
		this.captureTimer = setInterval(() => {
			if (!this.attempts.size && performance.now() - this.lastResultAt > CAPTURE_IDLE_MS) this.guard(() => this.stopCapture());
		}, CAPTURE_IDLE_MS);
	}

	private stopCapture(): void {
		if (this.captureTimer) clearInterval(this.captureTimer);
		this.captureTimer = null;
		if (!this.capturing) return;
		this.capturing = false;
		this.send({ type: 'captureStop' });
	}

	private onReply(m: ClipReply): void {
		if (m.id !== null) {
			const a = this.attempts.get(m.id);
			if (a?.timer) clearTimeout(a.timer);
			this.attempts.delete(m.id);
		}
		if (m.type === 'saved') {
			this.failures = 0;
			this.onSaved?.(m.name);
		} else this.onError?.(m.error);
	}

	close(): void {
		if (this.off) return;
		this.off = true;
		this.release();
		this.stream = null;
		this.onSaved = null;
		this.onError = null;
	}
}
