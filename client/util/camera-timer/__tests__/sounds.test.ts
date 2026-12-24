export {};

let mockSettings: Record<string, unknown> = {};
jest.mock('../../../db/settings/query', () => ({ getSetting: (key: string) => mockSettings[key] }));
jest.mock('../../platform', () => ({ isNative: () => false }));
jest.mock('../../storage', () => ({ resourceUri: (path: string) => path }));

const made: string[] = [];
let state = 'running';
let contexts = 0;

class FakeContext {
	currentTime = 0;
	sampleRate = 48000;
	destination = {};
	constructor() {
		contexts++;
	}
	get state() {
		return state;
	}
	resume = jest.fn(() => Promise.resolve());
	createBuffer = () => ({ silent: true });
	decodeAudioData = () => Promise.resolve({});
	createGain = () => ({ gain: { value: 1, setValueAtTime: jest.fn(), exponentialRampToValueAtTime: jest.fn() }, connect: jest.fn() });
	createOscillator = () => ({ frequency: {}, connect: jest.fn(), stop: jest.fn(), start: () => made.push('click') });
	createBufferSource = () => {
		const source: any = { connect: jest.fn(), start: () => !source.buffer.silent && made.push('beep') };
		return source;
	};
}

// The audio module keeps one context for the page, so each test takes a fresh one.
function load() {
	let mod: any;
	jest.isolateModules(() => {
		mod = { ...require('../sounds'), ...require('../../native-audio') };
	});
	return mod;
}

describe('camera timer sounds', () => {
	beforeEach(() => {
		made.length = 0;
		contexts = 0;
		state = 'running';
		(global as any).window = { AudioContext: FakeContext };
		(global as any).document = { addEventListener: jest.fn() };
		(global as any).fetch = jest.fn(() => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) }));
		mockSettings = { sounds_enabled: true, camera_timer_sound: true };
	});
	afterEach(() => {
		delete (global as any).window;
		delete (global as any).document;
		delete (global as any).fetch;
	});

	it('clicks at the start and beeps at the stop, loading nothing of its own', async () => {
		const audio = load();
		audio.preloadTimerSounds();
		await new Promise((r) => setTimeout(r, 0));
		const loaded = (global.fetch as jest.Mock).mock.calls.length;
		audio.playCameraSound('start');
		audio.playCameraSound('stop');
		expect(made).toEqual(['click', 'beep']);
		expect(global.fetch).toHaveBeenCalledTimes(loaded);
	});

	it.each([
		['its own switch', { sounds_enabled: true, camera_timer_sound: false }],
		['the master switch', { sounds_enabled: false, camera_timer_sound: true }],
	])('is silent with %s off, and opens no audio', (_name, values) => {
		mockSettings = values;
		const audio = load();
		audio.playCameraSound('start');
		audio.playCameraSound('stop');
		expect(made).toEqual([]);
		expect(contexts).toBe(0);
	});

	it('skips a sound the browser would only play later', () => {
		state = 'suspended';
		load().playCameraSound('start');
		expect(made).toEqual([]);
	});

	it('never throws into the solve', () => {
		(global as any).window.AudioContext = class {
			constructor() {
				throw new Error('no audio');
			}
		};
		expect(() => load().playCameraSound('stop')).not.toThrow();
	});
});
