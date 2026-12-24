import { cameraHoldsSolve, MISSING_HAND_MS } from '../decision';
import { CameraTimerEngine } from '../engine';

/**
 * The engine's sources and its brain worker, with every browser part faked: what it does when a
 * camera, a phone link or the brain goes away and comes back. Decisions are decision.test.ts.
 */

class FakeWorker {
	static made: FakeWorker[] = [];
	posted: any[] = [];
	terminated = false;
	onmessage: ((e: any) => void) | null = null;
	onerror: ((e: any) => void) | null = null;

	constructor() {
		FakeWorker.made.push(this);
	}

	postMessage(m: any) {
		this.posted.push(m);
	}

	terminate() {
		this.terminated = true;
	}

	say(data: any) {
		this.onmessage?.({ data });
	}

	count(type: string) {
		return this.posted.filter((m) => m.type === type).length;
	}
}

const mockReceivers: any[] = [];
jest.mock('../phone/receiver', () => ({
	PhoneReceiver: class {
		status = { stage: 'pairing', token: null, torch: null, rotation: 0 };
		clockShift = 0;
		clip: any = null;
		onStatus: any = null;
		onFrame: any = null;
		constructor() {
			mockReceivers.push(this);
		}
		start() {}
		repair() {
			this.go('pairing');
		}
		recordVideo() {}
		setClip(tap: any) {
			this.clip = tap;
		}
		close() {}
		go(stage: string) {
			this.status = { ...this.status, stage };
			this.onStatus?.(this.status);
		}
	},
}));

let now = 1000;
let getUserMedia: jest.Mock;

function fakeTrack() {
	const ended: (() => void)[] = [];
	return {
		label: 'Cam',
		getSettings: () => ({ deviceId: 'cam', width: 1280, height: 720, frameRate: 60 }),
		addEventListener: (type: string, fn: () => void) => type === 'ended' && ended.push(fn),
		stop: jest.fn(),
		end: () => ended.forEach((fn) => fn()),
	};
}

function fakeStream() {
	const track = fakeTrack();
	return { track, getTracks: () => [track], getVideoTracks: () => [track] };
}

/** A video element that hands out its frame callbacks by hand. */
function fakeVideo(play: () => Promise<void> = () => Promise.resolve()) {
	const video: any = {
		srcObject: null,
		videoWidth: 1280,
		videoHeight: 720,
		callbacks: [] as any[],
		play: jest.fn(play),
		requestVideoFrameCallback(fn: any) {
			video.callbacks.push(fn);
		},
		frame(t = now) {
			const due = video.callbacks;
			video.callbacks = [];
			due.forEach((fn: any) => fn(now, { mediaTime: t / 1000, captureTime: t, presentedFrames: Math.round(t) }));
		},
	};
	return video;
}

const phoneFrame = () => {
	const f: any = { displayWidth: 1280, displayHeight: 720, close: jest.fn() };
	f.clone = () => phoneFrame();
	return f;
};

const snap = (state: string) => ({ state, startT: null, pendingStopT: null, armMs: 0, stopRunMs: 0, pads: null, palms: [] });
const result = (state = 'idle') => ({ type: 'result', t: now, id: 1, ms: 5, hands: [], events: [], snap: snap(state), nextMs: 0 });
const settle = async () => {
	for (let i = 0; i < 20; i++) await Promise.resolve();
};

const engines: CameraTimerEngine[] = [];
function makeEngine() {
	const e = new CameraTimerEngine({ v: 1, brain: 'brain-abcdef.js', mediapipe: 'x', scramble: null });
	engines.push(e);
	return e;
}
const brain = () => FakeWorker.made[FakeWorker.made.length - 1];

const saved: Record<string, any> = {};
beforeEach(() => {
	(jest.useFakeTimers as any)({ doNotFake: ['performance'] });
	now = 1000;
	FakeWorker.made = [];
	mockReceivers.length = 0;
	getUserMedia = jest.fn(async () => fakeStream());
	const g: any = global;
	for (const k of ['window', 'Worker', 'VideoFrame', 'HTMLVideoElement', 'navigator', 'performance', 'MediaStream', 'document']) {
		saved[k] = Object.getOwnPropertyDescriptor(g, k);
	}
	class FakeVideoFrame {
		displayWidth = 1280;
		displayHeight = 720;
		close() {}
	}
	const define = (k: string, value: any) => Object.defineProperty(g, k, { value, configurable: true, writable: true });
	define('window', {
		VideoFrame: FakeVideoFrame,
		localStorage: { getItem: (): null => null, setItem: () => {} },
		MediaStreamTrackGenerator: class {
			writable = { getWriter: () => ({ write: async () => {}, close: async () => {} }) };
			stop() {}
		},
	});
	define('Worker', FakeWorker);
	define('MediaStream', class {});
	define('HTMLVideoElement', { prototype: { requestVideoFrameCallback: () => {} } });
	define('navigator', { userAgent: 'test', mediaDevices: { getUserMedia, enumerateDevices: async (): Promise<any[]> => [] } });
	define('performance', { now: () => now, timeOrigin: 0 });
	define('document', { createElement: () => ({ getContext: (): null => null }) });
});

afterEach(() => {
	engines.splice(0).forEach((e) => e.close());
	jest.useRealTimers();
	for (const k of Object.keys(saved)) {
		if (saved[k]) Object.defineProperty(global, k, saved[k]);
		else delete (global as any)[k];
	}
});

describe('the brain goes away', () => {
	it('loads it again by itself when one that worked dies (the graphics driver restarted)', async () => {
		const e = makeEngine();
		const video = fakeVideo();
		await e.open(video);
		brain().say({ type: 'ready', config: {} });
		video.frame();
		brain().say(result('ready'));
		brain().say({ type: 'error', message: 'context lost', fatal: true });
		expect(FakeWorker.made).toHaveLength(2);
		expect(e.status).toMatchObject({ stage: 'loading', error: null, padState: null });
		expect(e.latest).toEqual({ hands: [], snap: null });
		brain().say({ type: 'ready', config: {} });
		expect(e.status).toMatchObject({ stage: 'running', error: null });
		now += 20;
		video.frame();
		expect(brain().count('frame')).toBe(1);
	});

	it('starts a new brain when the camera is opened again after it failed to load', async () => {
		const e = makeEngine();
		await e.open(fakeVideo());
		brain().say({ type: 'error', message: 'wasm', fatal: true });
		expect(e.status).toMatchObject({ stage: 'error', error: 'brain' });

		await e.open(fakeVideo());
		expect(FakeWorker.made).toHaveLength(2);
		expect(FakeWorker.made[0].terminated).toBe(true);
		brain().say({ type: 'ready', config: {} });
		expect(e.status).toMatchObject({ stage: 'running', error: null });
	});

	it('starts a new brain when the camera is opened again after it stopped answering', async () => {
		const e = makeEngine();
		const video = fakeVideo();
		await e.open(video);
		brain().say({ type: 'ready', config: {} });
		video.frame();
		now += 6000;
		video.frame();
		expect(e.status).toMatchObject({ stage: 'error', error: 'brain' });

		const again = fakeVideo();
		await e.open(again);
		expect(FakeWorker.made).toHaveLength(2);
		brain().say({ type: 'ready', config: {} });
		now += 20;
		again.frame();
		expect(brain().count('frame')).toBe(1);
	});
});

describe('a brain that is busy for a while during a solve', () => {
	async function solvingEngine() {
		const e = makeEngine();
		const video = fakeVideo();
		await e.open(video);
		brain().say({ type: 'ready', config: {} });
		video.frame();
		brain().say({ ...result('solving'), snap: { ...snap('solving'), startT: 900 } });
		e.solveStartT = 900;
		return { e, video, resets: brain().count('reset') };
	}

	it('keeps the solve when no answer comes for longer than the stall limit', async () => {
		const { e, video, resets } = await solvingEngine();
		now += 20;
		video.frame();
		now += 6000;
		video.frame();
		expect(e.status).toMatchObject({ stage: 'error', error: 'brain' });

		brain().say({ ...result('solving'), snap: { ...snap('solving'), startT: 900 } });
		expect(e.status).toMatchObject({ stage: 'running', error: null });
		expect(FakeWorker.made).toHaveLength(1);
		expect(brain().count('reset')).toBe(resets);
		expect(cameraHoldsSolve(e.latest.snap, e.solveStartT)).toBe(true);
	});

	it('does not replace a brain that says it is repairing itself', async () => {
		const { e, resets } = await solvingEngine();
		brain().say({ type: 'error', message: 'GPU context lost', fatal: false });
		expect(FakeWorker.made).toHaveLength(1);
		expect(brain().count('reset')).toBe(resets);
		expect(e.status).toMatchObject({ stage: 'running', error: null });
	});
});

describe('the phone link', () => {
	async function phoneRunning() {
		const e = makeEngine();
		e.openPhone(fakeVideo());
		const phone = mockReceivers[mockReceivers.length - 1];
		brain().say({ type: 'ready', config: {} });
		phone.go('connected');
		phone.onFrame(phoneFrame(), now, 1);
		expect(e.status).toMatchObject({ stage: 'running', error: null });
		return { e, phone };
	}

	it('goes on when a short drop heals by itself, without touching the solve', async () => {
		const { e, phone } = await phoneRunning();
		brain().say(result('solving'));
		const resets = brain().count('reset');
		phone.go('lost');
		expect(e.status).toMatchObject({ stage: 'error', error: 'phone_lost' });
		now += 2000;
		phone.go('connected');
		phone.onFrame(phoneFrame(), now, 2);
		expect(e.status).toMatchObject({ stage: 'running', error: null });
		expect(brain().count('reset')).toBe(resets);
	});

	it('keeps saying the phone was lost when the brain finishes loading after it', () => {
		const e = makeEngine();
		e.openPhone(fakeVideo());
		const phone = mockReceivers[0];
		phone.go('connected');
		phone.onFrame(phoneFrame(), now, 1);
		phone.go('lost');
		brain().say({ type: 'ready', config: {} });
		expect(e.status).toMatchObject({ stage: 'error', error: 'phone_lost' });
	});

	it('takes frames of a new phone whose clock starts behind the last one', async () => {
		const { e, phone } = await phoneRunning();
		phone.onFrame(phoneFrame(), now + 400, 2);
		brain().say(result('idle'));
		phone.onFrame(phoneFrame(), now + 800, 3);
		brain().say(result('idle'));
		const sent = brain().count('frame');
		e.repairPhone();
		phone.go('connected');
		now += 300;
		phone.onFrame(phoneFrame(), now, 1);
		expect(brain().count('frame')).toBe(sent + 1);
	});

	it('asks for a better place until the hands are seen well, and again for a new picture', async () => {
		const { e, phone } = await phoneRunning();
		const rest = (wrist: number) => {
			for (const end = now + 1000; now < end; now += 16) brain().say({ ...result('ready'), hands: [[0.3, wrist, 0], [0.7, wrist, 0]] });
		};
		rest(0.95);
		expect(e.status.placing).toBe(true);
		rest(0.75);
		expect(e.status.placing).toBe(false);
		// The phone was turned the other way round: the wrists are now at the shown upper edge.
		phone.status = { ...phone.status, rotation: 180 };
		phone.go('connected');
		brain().say(result('idle'));
		expect(e.status.placing).toBe(true);
		rest(0.25);
		expect(e.status.placing).toBe(false);
		e.repairPhone();
		phone.go('connected');
		brain().say(result('idle'));
		expect(e.status.placing).toBe(true);
	});

	it('forgets the pads another camera taught the brain', async () => {
		const e = makeEngine();
		await e.open(fakeVideo());
		brain().say({ type: 'ready', config: {} });
		brain().say(result('ready'));
		const resets = brain().count('reset');
		e.openPhone(fakeVideo());
		expect(brain().count('reset')).toBe(resets + 1);
	});
});

describe('a hand that is not in the picture', () => {
	it('is named once the brain has missed it for a while, and until it is back', async () => {
		const e = makeEngine();
		await e.open(fakeVideo());
		brain().say({ type: 'ready', config: {} });
		const say = (missingHand?: 'left' | 'right' | null) => brain().say({ ...result('solving'), snap: { ...snap('solving'), missingHand } });
		say('right');
		now += MISSING_HAND_MS - 50;
		say('right');
		expect(e.status.missingHand).toBeNull();
		now += 50;
		say('right');
		expect(e.status.missingHand).toBe('right');
		say(null);
		expect(e.status.missingHand).toBeNull();
		say('left');
		expect(e.status.missingHand).toBeNull();
		// An older brain does not say.
		now += 5000;
		say(undefined);
		expect(e.status).toMatchObject({ missingHand: null, placing: false });
	});
});

describe('the picture', () => {
	it('moves to another video element mid-solve without reopening the camera or the solve', async () => {
		const e = makeEngine();
		const before = fakeVideo();
		await e.open(before);
		brain().say({ type: 'ready', config: {} });
		before.frame();
		brain().say(result('solving'));
		const resets = brain().count('reset');

		const after = fakeVideo();
		e.attachVideo(after);
		await settle();
		expect(getUserMedia).toHaveBeenCalledTimes(1);
		expect(brain().count('reset')).toBe(resets);
		expect(after.srcObject).toBeTruthy();
		now += 20;
		after.frame();
		// One pump, on the new element.
		before.frame();
		expect(brain().count('frame')).toBe(2);
	});

	it('says so when frames stop coming, and goes on when they come back', async () => {
		const e = makeEngine();
		const video = fakeVideo();
		await e.open(video);
		brain().say({ type: 'ready', config: {} });
		video.frame();
		brain().say(result('solving'));
		now += 4000;
		jest.advanceTimersByTime(1000);
		expect(e.status).toMatchObject({ stage: 'error', error: 'camera' });
		video.frame();
		expect(e.status).toMatchObject({ stage: 'running', error: null });
	});

	it('is not missed while the tab is hidden', async () => {
		const e = makeEngine();
		const video = fakeVideo();
		await e.open(video);
		brain().say({ type: 'ready', config: {} });
		video.frame();
		e.setHidden(true);
		now += 60000;
		jest.advanceTimersByTime(1000);
		expect(e.status.stage).toBe('running');
		e.setHidden(false);
		now += 500;
		jest.advanceTimersByTime(1000);
		expect(e.status.stage).toBe('running');
	});
});

describe('a frame on the wall clock', () => {
	it('is as old as it is, also after the page clock fell behind (the computer slept)', async () => {
		const e = makeEngine();
		jest.setSystemTime(1_700_000_000_000);
		expect(e.toEpoch(now - 200)).toBe(1_699_999_999_800);
		// An hour asleep: Date.now() moved on, performance.now() did not.
		jest.setSystemTime(1_700_003_600_000);
		expect(e.toEpoch(now - 200)).toBe(1_700_003_599_800);
	});

	it('adds the phone clock shift, and nothing for the computer camera', async () => {
		const e = makeEngine();
		jest.setSystemTime(1_700_000_000_000);
		e.openPhone(fakeVideo());
		mockReceivers[0].clockShift = -400;
		expect(e.toEpoch(now)).toBe(1_699_999_999_600);
		await e.open(fakeVideo());
		expect(e.toEpoch(now)).toBe(1_700_000_000_000);
	});
});

describe('solve clips', () => {
	it('get the open camera, its end, the phone, and each result after the timer had it', async () => {
		const e = makeEngine();
		const seen: string[] = [];
		const tap: any = {
			localStream: (s: any) => seen.push(s ? 'stream' : 'none'),
			result: () => seen.push('clip'),
		};
		e.onResult = () => seen.push('timer');
		await e.open(fakeVideo());
		e.setClip(tap);
		brain().say({ type: 'ready', config: {} });
		brain().say(result());
		e.openPhone(fakeVideo());
		expect(mockReceivers[0].clip).toBe(tap);
		await e.open(fakeVideo());
		expect(seen).toEqual(['stream', 'timer', 'clip', 'none', 'stream']);
	});
});

it('leaves nothing running when it is closed while the camera is opening', async () => {
	const e = makeEngine();
	let started: () => void = () => {};
	const opening = e.open(fakeVideo(() => new Promise<void>((r) => (started = r))));
	await settle();
	e.close();
	started();
	await opening;
	expect(FakeWorker.made).toHaveLength(0);
	expect(jest.getTimerCount()).toBe(0);
});
