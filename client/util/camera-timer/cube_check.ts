import { is3x3CubeType } from '../../components/timer/helpers/util';
import { DEFAULT_SOLVED_STATE } from '../smart_cube/facelets';
import type { PadPoint } from './decision';

/**
 * The page's side of the cube check: a worker of its own (named in the brain's manifest) reads
 * the cube on the table and says whether it is scrambled as asked when the hands go on the pads,
 * and solved when the time stops. A start waits a moment for the answer about the scramble, and
 * one that does not fit holds it back until the user starts anyway. The rest is only a line of
 * text: the time and the solve never change with it.
 *
 *   to worker:   learn { id, frame, state } | check { id, frame, expected, colors, pads, last }
 *   from worker: result { kind: 'learn', id, ok, missing, colors, state, stickers }
 *                | result { kind: 'check', id, verdict, reason, ... } | error { id, kind, message }
 *
 * The engine holds one CubeCheck or null (setCube); with the check off it is null and no frame
 * is copied. The worker closes every frame it is sent.
 */

export type CubeColors = Record<string, number[]>;

/** Hands went on the pads (the scramble is expected), or the time stopped (a solved cube is). */
export type CubeMoment = 'ready' | 'stop';

/**
 * What can be asked on a puzzle. The method types hold drills that end before the cube is solved;
 * a mirror cube has no colours and multi blind has several cubes on the table.
 */
export function cubeMoments(cubeType: string, scrambleSubset?: string | null): CubeMoment[] {
	if (!is3x3CubeType(cubeType, scrambleSubset) || scrambleSubset === '333mirror' || scrambleSubset === '333mbld') return [];
	return cubeType === '333' || cubeType === 'wca' ? ['ready', 'stop'] : ['ready'];
}

/** What the user is told; 'was_mismatch' after a solve whose scramble did not fit, 'colors' when the learnt colours cannot be right, 'failed' when the worker cannot be loaded. */
export type CubeSays = 'mismatch' | 'orientation' | 'was_mismatch' | 'unsolved' | 'colors' | 'failed';

export interface CubeAnswer {
	verdict: 'match' | 'mismatch' | 'unreadable';
	reason: string | null;
	oneTurn?: string | null;
	faces?: number;
	read?: number;
	wrong?: number;
}

/** A sticker the worker read while learning, in shares of the picture; `read` is a face letter. */
export interface CubeMark {
	x: number;
	y: number;
	read: string | null;
}

export interface CubeSetting {
	colors: CubeColors;
	on: boolean;
}

const SECOND_FRAME_MS = 100;
// Frames stopped coming after the event: what they show later is not that moment any more.
const TOO_LATE_MS = 1000;
// The green waits this long for the answer about the scramble, and lights without one.
const HOLD_START_MS = 700;
// The question about the scramble goes out once both hands have rested this long, ahead of the
// ready event, and not more often than this when they keep moving.
const EARLY_ASK_MS = 50;
const EARLY_GAP_MS = 1000;
// Glare or a shadow keeps the cube from being learnt this long before it is said.
const BAD_LIGHT_MS = 3000;
// The frame that warms the worker up goes out under this id, which no question has.
const WARM_UP_ID = 0;

const STORAGE_KEY = 'zkt_camera_timer_cube';

/** Only a mismatch is said, and colours to learn again: a cube nobody could read, or one that fits, needs no words. */
export function cubeSays(moment: CubeMoment, answer: Pick<CubeAnswer, 'verdict' | 'reason'>): CubeSays | null {
	if (answer.verdict === 'unreadable' && answer.reason === 'colors') return 'colors';
	if (answer.verdict !== 'mismatch') return null;
	if (moment === 'stop') return 'unsolved';
	return answer.reason === 'orientation' ? 'orientation' : 'mismatch';
}

/** The learnt colours and whether the check is on. Kept on this computer only. */
export function readCubeSetting(): CubeSetting | null {
	try {
		const s = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
		const known = [...'URFDLB'].every((face) => Array.isArray(s?.colors?.[face]) && s.colors[face].length === 3);
		return known ? { colors: s.colors, on: !!s.on } : null;
	} catch (e) {
		return null;
	}
}

/** null forgets the cube. */
export function storeCubeSetting(setting: CubeSetting | null): void {
	try {
		if (setting) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(setting));
		else window.localStorage.removeItem(STORAGE_KEY);
	} catch (e) {
		// works until the page is closed
	}
}

export class CubeCheck {
	colors: CubeColors | null;
	/** The stickers read last while learning, for the overlay. */
	marks: CubeMark[] = [];
	/** The state the cube was expected in, when the latest scramble question ended in a mismatch. */
	mismatched: string | null = null;
	/** The scramble on the pads does not fit: a lift starts nothing. */
	refused = false;

	/** The answer to the latest question; older ones are dropped. */
	onAnswer: ((moment: CubeMoment, expected: string, answer: CubeAnswer) => void) | null = null;
	/** After every frame read while learning. `turned`: the first side is known, the other is not; `badLight`: glare or a shadow has kept it from going on. */
	onLearning: ((turned: boolean, badLight: boolean) => void) | null = null;
	/** Learning ended: with the colours, or with null when the worker is gone. */
	onLearnt: ((colors: CubeColors | null) => void) | null = null;

	private url: string;
	private worker: Worker | null = null;
	private id = 0;
	private question: { id: number; moment: CubeMoment; expected: string; pads: PadPoint[] | null; at: number; firstT: number | null; retry?: PadPoint[] | null } | null = null;
	private framesDone = true;
	private waitFrom: number | null = null;
	private passed: string | null = null;
	/** The question asked ahead of the ready event, for the rest that began at `restT`. */
	private early: { restT: number; expected: string; id: number; answer: CubeAnswer | null } | null = null;
	private earlyAt = -Infinity;
	private seenT = 0;
	private learning = false;
	private learnState: unknown = null;
	private learnBusy = false;
	private learnSize = { w: 1, h: 1 };
	private learnT = 0;
	private badLightSince: number | null = null;
	private badLight = false;
	/** The worker has checked no frame yet: its first takes far longer than the next ones. */
	private cold = true;
	/** The next camera frame is for warming it up. */
	private warmUp = false;
	private answered = false;

	constructor(url: string, colors: CubeColors | null) {
		this.url = url;
		this.colors = colors;
	}

	/** `at`: capture time of the frame the event is about; the two frames read come after it. */
	ask(moment: CubeMoment, expected: string, pads: PadPoint[] | null, at: number): void {
		if (!this.colors || this.learning) return;
		this.question = { id: ++this.id, moment, expected, pads, at, firstT: null };
		this.framesDone = false;
	}

	/**
	 * Both hands have rested on the table for `restMs` at frame time `t` (0: they do not). What was
	 * asked during a rest is dropped with it.
	 */
	resting(restMs: number, t: number, expected: () => string | null, palms: PadPoint[]): void {
		if (this.early && (!restMs || t - restMs !== this.early.restT)) this.dropEarly();
		this.warmUp = this.cold && !restMs && !!this.colors;
		if (this.early || this.question || restMs < EARLY_ASK_MS || t - this.earlyAt < EARLY_GAP_MS) return;
		const state = expected();
		if (!state) return;
		this.ask('ready', state, palms, t);
		if (!this.question) return;
		this.early = { restT: t - restMs, expected: state, id: this.id, answer: null };
		this.earlyAt = t;
	}

	/**
	 * The hands are ready: the answer about the scramble counts from here. `hold`: the start waits
	 * for it, and a mismatch refuses it.
	 */
	ready(expected: string, pads: PadPoint[] | null, t: number, hold: boolean): void {
		const early = this.early?.expected === expected ? this.early : null;
		const open = !!early && this.question?.id === early.id;
		if (!open) this.question = null;
		this.early = null;
		this.mismatched = null;
		this.refused = false;
		this.waitFrom = null;
		const again = early?.answer?.verdict === 'unreadable';
		if (!open && (!early?.answer || again)) this.ask('ready', expected, pads, t);
		else if (open) this.question!.retry = pads;
		if (hold && expected !== this.passed && (this.question || early?.answer)) this.waitFrom = t;
		if (early?.answer && !again) this.settle('ready', expected, early.answer);
	}

	/** The scramble on the page changed, or a solve began: nothing is held or refused any more. */
	release(): void {
		this.refused = false;
		this.waitFrom = null;
	}

	private dropEarly(): void {
		if (this.question?.id === this.early!.id) {
			this.question = null;
			this.framesDone = true;
		}
		this.early = null;
	}

	/** Must the digits stay without their green at frame time `t`? Lit once, it is not taken back. */
	holdsStart(t: number): boolean {
		if (this.waitFrom !== null && t - this.waitFrom >= HOLD_START_MS) this.waitFrom = null;
		return this.refused || this.waitFrom !== null;
	}

	/** The user starts with this scramble as it is. */
	startAnyway(): void {
		this.passed = this.mismatched;
		this.refused = false;
	}

	/** The hands are on the pads again: what was asked or seen before belongs to another attempt. */
	forget(): void {
		this.early = null;
		this.question = null;
		this.framesDone = true;
		this.mismatched = null;
		this.refused = false;
		this.waitFrom = null;
	}

	/** Starts teaching, or starts it over. */
	learn(): void {
		this.id++;
		this.forget();
		this.learning = true;
		this.learnState = null;
		this.learnBusy = false;
		this.badLightSince = null;
		this.badLight = false;
		this.marks = [];
	}

	stopLearning(): void {
		if (!this.learning) return;
		this.learning = false;
		this.marks = [];
	}

	/** Asked for every camera frame: is this one needed? */
	wants(t: number): boolean {
		this.seenT = t;
		if (this.learning) return !this.learnBusy;
		const q = this.question;
		if (!q) return this.warmUp;
		if (this.framesDone) return false;
		if (t - q.at > TOO_LATE_MS) {
			this.framesDone = true;
			return false;
		}
		return q.firstT === null ? t > q.at : t - q.firstT >= SECOND_FRAME_MS;
	}

	/** Takes over a frame `wants` said yes to. */
	take(frame: any, t: number): void {
		const worker = this.start();
		if (this.learning) {
			this.learnBusy = true;
			this.learnT = t;
			this.learnSize = { w: frame.displayWidth, h: frame.displayHeight };
			worker.postMessage({ type: 'learn', id: ++this.id, frame, state: this.learnState }, [frame]);
			return;
		}
		const q = this.question;
		this.cold = false;
		this.warmUp = false;
		if (!q) {
			worker.postMessage({ type: 'check', id: WARM_UP_ID, frame, expected: DEFAULT_SOLVED_STATE, colors: this.colors, pads: null, last: true }, [frame]);
			return;
		}
		const last = q.firstT !== null;
		if (last) this.framesDone = true;
		else q.firstT = t;
		worker.postMessage({ type: 'check', id: q.id, frame, expected: q.expected, colors: this.colors, pads: q.pads, last }, [frame]);
	}

	private start(): Worker {
		if (this.worker) return this.worker;
		const worker = new Worker(this.url);
		this.worker = worker;
		worker.onmessage = (e: MessageEvent) => this.onMessage(e.data);
		worker.onerror = () => {
			worker.terminate();
			this.worker = null;
			// One that never answered would only fail again.
			this.cold = this.answered;
			this.answered = false;
			this.waitFrom = null;
			if (!this.learning) return;
			this.learning = false;
			this.onLearnt?.(null);
		};
		return worker;
	}

	private onMessage(m: any): void {
		this.answered = true;
		if (!m || m.id === WARM_UP_ID || m.id !== this.id) return;
		if (m.kind === 'learn') {
			if (!this.learning) return;
			this.learnBusy = false;
			if (m.type !== 'result') return;
			this.learnState = m.state;
			this.marks = (m.stickers || []).map((s: CubeMark) => ({ x: s.x / this.learnSize.w, y: s.y / this.learnSize.h, read: s.read }));
			if (m.ok && !m.missing.length) {
				this.learning = false;
				this.colors = m.colors;
				this.onLearnt?.(m.colors);
			} else {
				this.noteLight(!!m.ok, m.reason);
				this.onLearning?.(m.missing.length < 6, this.badLight);
			}
			return;
		}
		const q = this.question;
		if (!q) return;
		if (m.type !== 'result') {
			this.waitFrom = null;
			return;
		}
		// The first frame can be enough; then the second is not taken any more.
		this.question = null;
		this.framesDone = true;
		if (this.early?.id === q.id) this.early.answer = m;
		// Asked before the hands were ready and not read: once more, now that they are.
		else if (q.retry !== undefined && m.verdict === 'unreadable') this.ask(q.moment, q.expected, q.retry, this.seenT);
		else this.settle(q.moment, q.expected, m);
	}

	private settle(moment: CubeMoment, expected: string, answer: CubeAnswer): void {
		if (moment === 'ready' && answer.verdict === 'mismatch') {
			this.mismatched = expected;
			this.refused = this.waitFrom !== null;
		}
		this.waitFrom = null;
		this.onAnswer?.(moment, expected, answer);
	}

	/** A frame that was read ends it; one without a cube to read says nothing about the light. */
	private noteLight(ok: boolean, reason: string | null): void {
		if (ok) {
			this.badLightSince = null;
			this.badLight = false;
		} else if (reason === 'light') {
			this.badLightSince ??= this.learnT;
			if (this.learnT - this.badLightSince >= BAD_LIGHT_MS) this.badLight = true;
		}
	}

	close(): void {
		this.worker?.terminate();
		this.worker = null;
		this.onAnswer = null;
		this.onLearning = null;
		this.onLearnt = null;
	}
}
