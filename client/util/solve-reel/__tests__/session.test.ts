// The recorder and the session together, on a fake camera; drawing and encoding are stubbed.
jest.mock('react', () => ({useSyncExternalStore: (_: unknown, get: () => unknown) => get()}));
jest.mock('../../../i18n/i18n', () => ({__esModule: true, default: {t: (k: string) => k, language: 'en'}}));
jest.mock('../../time', () => ({getTimeString: (s: number) => s.toFixed(2)}));
jest.mock('../../../db/settings/query', () => ({getSetting: (): undefined => undefined}));
jest.mock('../../save-file', () => ({shareImage: jest.fn()}));
jest.mock('../../media-saver', () => ({saveVideoToGallery: jest.fn()}));
jest.mock('../count', () => ({countReel: jest.fn()}));
jest.mock('../../../lib/pb_share/card_assets', () => ({
	loadCardFonts: async () => {},
	loadCardImage: async (): Promise<null> => null,
	loadVideoFrame: async (): Promise<null> => null,
	renderPresetForCard: (): null => null,
	renderScramblePicture: async (): Promise<null> => null,
}));
const mockDrawPbCard = jest.fn();
jest.mock('../../../lib/pb_share/render_card', () => ({drawPbCard: (...a: unknown[]) => mockDrawPbCard(...a), PB_CARD_WIDTH: 1, PB_CARD_HEIGHT: 1}));
jest.mock('../../../components/timer/pb_share/useCardLook', () => ({resolveCardColors: () => ({bgColor: '', textColor: '', accentColor: '', logoPath: ''})}));
jest.mock('../../../components/store', () => ({getStore: (): null => null}));
jest.mock('../../storage', () => ({getStorageURL: () => ''}));
jest.mock('../../smart_cube/gyro_recorder', () => ({gyroSamplesBetween: (): unknown[] => []}));
jest.mock('../draw', () => ({REEL_W: 1, REEL_H: 1, drawEndFrame: jest.fn()}));
jest.mock('../cube3d', () => ({createReelCube: async (): Promise<null> => null}));
const mockCompose = jest.fn();
jest.mock('../compose', () => ({loadComposer: async () => ({compose: mockCompose})}));

import i18n from '../../../i18n/i18n';
import {saveVideoToGallery} from '../../media-saver';
import {discardReel, makeReel, reelSolveEnded, reelSolveStarted, saveReel, setReelAuto, startReel, stopCamera, stopReel, undoDiscard, useReelState, ReelSolve} from '../session';

class FakeTrack {
	live = true;
	private ended: (() => void)[] = [];
	stop() {
		this.live = false;
	}
	addEventListener(_: string, fn: () => void) {
		this.ended.push(fn);
	}
	/** The system takes the camera: unlike stop(), this one is announced. */
	takeAway() {
		this.live = false;
		this.ended.forEach((fn) => fn());
	}
}

class FakeStream {
	track = new FakeTrack();
	getTracks() {
		return [this.track];
	}
	getVideoTracks() {
		return [this.track];
	}
	get active() {
		return this.track.live;
	}
}

class FakeRecorder {
	static isTypeSupported() {
		return true;
	}
	state = 'inactive';
	mimeType = 'video/mp4';
	ondataavailable: (e: {data: Blob}) => void;
	onstop: () => void;
	constructor(private stream: FakeStream) {}
	start() {
		if (!this.stream.active) throw new Error('NotSupportedError');
		this.state = 'recording';
	}
	stop() {
		this.state = 'inactive';
		this.ondataavailable({data: new Blob(['x'])});
		void Promise.resolve().then(() => this.onstop());
	}
}

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
let stream: FakeStream;
let openCamera: () => Promise<FakeStream>;

const flush = async () => {
	for (let i = 0; i < 80; i++) await Promise.resolve();
};
const pass = async (ms: number) => {
	await flush();
	for (let t = 0; t < ms; t += 250) {
		jest.advanceTimersByTime(250);
		await flush();
	}
};
const solve = (over: Partial<ReelSolve> = {}): ReelSolve => ({
	moves: [
		{turn: 'R', completedAt: 0},
		{turn: "R'", completedAt: 900},
	],
	timeMs: 7110,
	measuredMs: 7110,
	startState: SOLVED,
	scramble: '',
	size: 3,
	isPro: true,
	username: 'x',
	avatarUrl: null,
	timerBackground: null,
	prevPbSec: null,
	penalty: () => ({dnf: false, plusTwo: false}),
	isNewPb: () => false,
	...over,
});
const status = () => useReelState().job?.status;
async function solveOnce(over: Partial<ReelSolve> = {}) {
	reelSolveStarted(Date.now());
	await pass(1000);
	void reelSolveEnded(solve(over));
	await pass(3000);
}

beforeEach(() => {
	jest.useFakeTimers({doNotFake: ['performance']} as any);
	mockCompose.mockReset().mockImplementation(async (p: any) => {
		p.drawEnd({}, {}, 0, null);
		return new Blob(['v']);
	});
	mockDrawPbCard.mockReset();
	setReelAuto(true);
	(global as any).MediaRecorder = FakeRecorder;
	(global as any).document = {createElement: () => ({getContext: () => ({})})};
	openCamera = async () => (stream = new FakeStream());
	Object.defineProperty(global, 'navigator', {configurable: true, value: {mediaDevices: {getUserMedia: () => openCamera()}}});
});

afterEach(() => {
	stopReel();
	jest.useRealTimers();
	delete (global as any).document;
	delete (global as any).MediaRecorder;
});

describe('solve video session', () => {
	it('makes a video of each solve', async () => {
		await startReel();
		await pass(5000);
		await solveOnce();
		expect(status()).toBe('ready');
		await pass(5000);
		await solveOnce();
		expect(status()).toBe('ready');
		expect(mockCompose).toHaveBeenCalledTimes(2);
	});

	it('only offers a video until it is asked for', async () => {
		setReelAuto(false);
		await startReel();
		await pass(5000);
		await solveOnce();
		await pass(60000);
		expect(status()).toBe('offered');
		expect(mockCompose).not.toHaveBeenCalled();
		makeReel();
		await flush();
		expect(status()).toBe('ready');
		expect(mockCompose).toHaveBeenCalledTimes(1);
	});

	it('makes the video asked for before the footage is complete', async () => {
		setReelAuto(false);
		await startReel();
		await pass(5000);
		reelSolveStarted(Date.now());
		await pass(1000);
		void reelSolveEnded(solve());
		makeReel();
		await pass(3000);
		expect(status()).toBe('ready');
	});

	it('drops an offer when the next solve starts, and offers that one', async () => {
		setReelAuto(false);
		await startReel();
		await pass(5000);
		await solveOnce();
		reelSolveStarted(Date.now());
		await pass(1000);
		expect(useReelState().job).toBeNull();
		void reelSolveEnded(solve());
		await pass(3000);
		expect(status()).toBe('offered');
		expect(mockCompose).not.toHaveBeenCalled();
	});

	it('takes a waiting offer when every solve is turned on, and it outlives the camera', async () => {
		setReelAuto(false);
		await startReel();
		await pass(5000);
		await solveOnce();
		stopCamera();
		expect(status()).toBe('offered');
		setReelAuto(true);
		await flush();
		expect(status()).toBe('ready');
	});

	it('records a solve started while the last one is still taking its tail', async () => {
		await startReel();
		await pass(5000);
		reelSolveStarted(Date.now());
		await pass(1000);
		void reelSolveEnded(solve());
		await pass(1000);
		await solveOnce();
		expect(status()).toBe('ready');
		await pass(30000);
		await solveOnce();
		expect(status()).toBe('ready');
	});

	it('keeps a ready video when the camera goes off, until the next solve', async () => {
		await startReel();
		await pass(5000);
		await solveOnce();
		await pass(5 * 60 * 1000);
		expect(useReelState().armed).toBe(false);
		expect(stream.active).toBe(false);
		expect(status()).toBe('ready');
		reelSolveStarted(Date.now());
		expect(useReelState().job).toBeNull();
		expect(useReelState().solving).toBe(false);
	});

	it('holds the work on a thrown away video, and goes on with it after an undo', async () => {
		await startReel();
		reelSolveStarted(Date.now());
		await pass(7110);
		void reelSolveEnded(solve());
		discardReel();
		await pass(3000);
		expect(mockCompose).not.toHaveBeenCalled();
		undoDiscard();
		await flush();
		expect(mockCompose).toHaveBeenCalledTimes(1);
		expect(mockCompose.mock.calls[0][0].hold()).toBeNull();
		expect(useReelState().job?.status).toBe('ready');
	});

	it('remembers a saved video through a discard and undo, and not for the next one', async () => {
		(saveVideoToGallery as jest.Mock).mockResolvedValue('downloaded');
		await startReel();
		await pass(5000);
		await solveOnce();
		await saveReel();
		expect(useReelState().job?.saved).toBe(true);
		discardReel();
		undoDiscard();
		expect(useReelState().job?.saved).toBe(true);
		await solveOnce();
		expect(status()).toBe('ready');
		expect(useReelState().job?.saved).toBeFalsy();
	});

	it('writes step names on the card without Turkish casing', async () => {
		i18n.language = 'tr';
		await startReel();
		await pass(5000);
		await solveOnce({
			stepRows: () => [
				{step_name: 'eoline', step_index: 0, total_time: 3},
				{step_name: 'll', step_index: 1, total_time: 4},
			],
		});
		i18n.language = 'en';
		expect(mockDrawPbCard.mock.calls[0][1].phases.map((x: any) => x.label)).toEqual(['EOLINE', 'LL']);
	});

	it('never makes a video that stays thrown away', async () => {
		await startReel();
		reelSolveStarted(Date.now());
		await pass(7110);
		void reelSolveEnded(solve());
		discardReel();
		await pass(6000);
		expect(mockCompose).not.toHaveBeenCalled();
		expect(useReelState().job).toBeNull();
	});

	it('finishes a video whose camera is turned off during the tail', async () => {
		await startReel();
		await pass(5000);
		reelSolveStarted(Date.now());
		await pass(1000);
		void reelSolveEnded(solve());
		await pass(500);
		stopCamera();
		await pass(3000);
		expect(status()).toBe('ready');
	});

	it('says so when the camera is taken away during a solve', async () => {
		await startReel();
		await pass(5000);
		reelSolveStarted(Date.now());
		await pass(500);
		stream.track.takeAway();
		await pass(5000);
		expect(useReelState()).toMatchObject({armed: false, solving: true});
		await reelSolveEnded(solve());
		expect(useReelState().solving).toBe(false);
		expect(status()).toBe('failed');
	});

	it('notices a dead camera that was never announced', async () => {
		await startReel();
		stream.track.live = false;
		await pass(2500);
		expect(useReelState().armed).toBe(false);
	});

	it('closes a camera that opens after it was turned off', async () => {
		let opened: () => void;
		openCamera = () => new Promise((r) => (opened = () => r((stream = new FakeStream()))));
		const starting = startReel();
		await flush();
		stopCamera();
		opened();
		expect(await starting).toBeNull();
		expect(stream.active).toBe(false);
		expect(useReelState()).toMatchObject({armed: false, arming: false});
	});

	it('tells why the camera did not open', async () => {
		openCamera = () => Promise.reject(Object.assign(new Error(), {name: 'NotAllowedError'}));
		expect(await startReel()).toBe('denied');
	});

	const card = () => mockDrawPbCard.mock.calls[0][1];

	it('writes the time the solve is saved with, and no record a +2 took back', async () => {
		await startReel();
		await pass(5000);
		await solveOnce({penalty: () => ({dnf: false, plusTwo: true}), isNewPb: () => true, prevPbSec: 8});
		expect(card().time).toBe('9.11+');
		expect(card().labels.title).toBe('3x3');
	});

	it('takes the gap to the old record from the time with the +2', async () => {
		await startReel();
		await pass(5000);
		await solveOnce({penalty: () => ({dnf: false, plusTwo: true}), isNewPb: () => true, prevPbSec: 10});
		expect(card().labels.title).toBe('PB_SHARE.CARD_RECORD');
		expect(card().labels.subtitle).toContain('-0.89');
	});
});
