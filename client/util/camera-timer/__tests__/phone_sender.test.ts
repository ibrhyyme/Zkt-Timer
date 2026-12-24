const answers: Record<string, any> = {};
const handlers: Record<string, (data?: any) => void> = {};
const sent: { event: string; data: any }[] = [];
let lost = 0;
jest.mock('../../socket/socketio', () => ({
	socketClient: () => ({
		on: (event: string, fn: any) => (handlers[event] = fn),
		off: () => {},
		emit: (event: string, data: any) => sent.push({ event, data }),
		timeout: (ms: number) => ({
			emit: (event: string, _data: any, ack: any) => {
				if (lost-- > 0) setTimeout(() => ack(new Error('timeout')), ms);
				else ack(null, answers[event]);
			},
		}),
	}),
}));

const mockLocal = { allowed: true };
jest.mock('../phone/local_network', () => ({ askLocalNetwork: async (ask: () => void) => (mockLocal.allowed || ask(), mockLocal.allowed) }));
import { PhoneSender, SenderStatus } from '../phone/sender';

const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/159.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/18.7 Mobile/15E148 Safari/604.1';

const candidate = (address: string) => `a=candidate:1 1 udp 2113937151 ${address} 50000 typ host`;
const HOME = ['v=0', 'c=IN IP4 192.168.0.21', candidate('192.168.0.21'), ''].join('\r\n');

class FakePeer {
	static last: FakePeer;
	static answer = '';
	static stats: any[] = [];
	remote = '';
	static gathering = 'complete';
	getStats = async () => new Map(FakePeer.stats.map((s) => [s.id, s]));
	connectionState = 'new';
	iceGatheringState = FakePeer.gathering;
	addEventListener() {}
	removeEventListener() {}
	localDescription = { sdp: FakePeer.answer };
	onconnectionstatechange: any = null;
	ondatachannel: any = null;
	close = jest.fn();
	constructor() {
		FakePeer.last = this;
	}
	async setRemoteDescription(d: any) {
		this.remote = d.sdp;
	}
	async createAnswer() {
		return {};
	}
	async setLocalDescription() {}
	go(state: string) {
		this.connectionState = state;
		this.onconnectionstatechange?.();
	}
}

interface FakeCamera {
	id: string;
	label: string;
	torch?: boolean;
	broken?: boolean;
}
let cameras: FakeCamera[];
let opened: { id: string; live: boolean }[];
const live = () => opened.filter((o) => o.live).map((o) => o.id);

function getUserMedia({ video }: any) {
	const camera = video.deviceId ? cameras.find((c) => c.id === video.deviceId.exact) : cameras[0];
	if (!camera || camera.broken) return Promise.reject(Object.assign(new Error(), { name: 'NotReadableError' }));
	const entry = { id: camera.id, live: true };
	opened.push(entry);
	const track = {
		label: camera.label,
		getSettings: () => ({ deviceId: camera.id, width: 1280, height: 720, frameRate: 30 }),
		getCapabilities: () => (camera.torch ? { torch: true } : {}),
		addEventListener: () => {},
		stop: () => (entry.live = false),
	};
	return Promise.resolve({ getTracks: () => [track], getVideoTracks: () => [track] });
}

const saved: Record<string, any> = {};
let sender: PhoneSender;
let preview: any;
let seen: SenderStatus;
const settle = async () => {
	for (let i = 0; i < 40; i++) await Promise.resolve();
};

async function start(ua = ANDROID) {
	(navigator as any).userAgent = ua;
	sender = new PhoneSender();
	sender.onStatus = (s) => (seen = s);
	sender.start('T'.repeat(22), preview);
	await settle();
}

async function connect() {
	handlers['camlink:signal']({ kind: 'offer', sdp: HOME });
	await settle();
	FakePeer.last.go('connected');
}

beforeEach(() => {
	(jest.useFakeTimers as any)({ doNotFake: ['performance'] });
	answers['camlink:join'] = { ok: true };
	cameras = [{ id: 'main', label: 'camera 0, facing back', torch: true }];
	opened = [];
	preview = { play: async () => {} };
	sent.length = 0;
	lost = 0;
	FakePeer.answer = HOME;
	FakePeer.gathering = 'complete';
	FakePeer.stats = [];
	const g: any = global;
	const define = (k: string, value: any) => {
		saved[k] = Object.getOwnPropertyDescriptor(g, k);
		Object.defineProperty(g, k, { value, configurable: true, writable: true });
	};
	class Reader {
		readable = { getReader: () => ({ read: () => new Promise(() => {}), cancel: async () => {} }) };
	}
	define('window', { VideoEncoder: class {}, VideoFrame: class {}, MediaStreamTrackProcessor: Reader, addEventListener: () => {}, removeEventListener: () => {} });
	define('document', { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} });
	define('screen', { orientation: { angle: 90, addEventListener: () => {}, removeEventListener: () => {} } });
	define('RTCPeerConnection', FakePeer);
	define('navigator', {
		userAgent: ANDROID,
		maxTouchPoints: 5,
		mediaDevices: { getUserMedia, enumerateDevices: async () => cameras.map((c) => ({ kind: 'videoinput', deviceId: c.id, label: c.label })) },
	});
});

afterEach(() => {
	sender.close();
	jest.useRealTimers();
	for (const k of Object.keys(saved)) saved[k] ? Object.defineProperty(global, k, saved[k]) : delete (global as any)[k];
});

describe('PhoneSender lets go of the camera when the link is over', () => {
	it('after a QR that was already used', async () => {
		answers['camlink:join'] = { error: 'expired' };
		await start();
		expect(seen).toMatchObject({ stage: 'expired', ended: true, torch: null });
		expect(live()).toEqual([]);
	});

	it('when the computer never sends its offer', async () => {
		await start();
		expect(live()).toEqual(['main']);
		jest.advanceTimersByTime(15001);
		await settle();
		expect(seen).toMatchObject({ stage: 'error', error: 'network', ended: true });
		expect(live()).toEqual([]);
	});

	it('when the connection does not come up in time', async () => {
		await start();
		handlers['camlink:signal']({ kind: 'offer', sdp: HOME });
		await settle();
		FakePeer.last.go('connecting');
		jest.advanceTimersByTime(14000);
		expect(seen.stage).toBe('connecting');
		jest.advanceTimersByTime(1001);
		expect(seen).toMatchObject({ stage: 'error', error: 'network', ended: true });
		expect(live()).toEqual([]);
		expect(FakePeer.last.close).toHaveBeenCalled();
	});

	it('but stays once it is connected', async () => {
		await start();
		await connect();
		jest.advanceTimersByTime(20000);
		await settle();
		expect(seen.stage).toBe('connected');
		expect(live()).toEqual(['main']);
	});

	it('when the computer closes the link', async () => {
		await start();
		await connect();
		const ctl: any = { label: 'ctl', readyState: 'open', send: () => {} };
		FakePeer.last.ondatachannel({ channel: ctl });
		ctl.onclose();
		expect(seen).toMatchObject({ stage: 'lost', ended: true });
		expect(live()).toEqual([]);
	});

	it('when the page closes it in the middle of a picture, for another QR', async () => {
		await start();
		await connect();
		expect(live()).toEqual(['main']);
		sender.close();
		expect(live()).toEqual([]);
		expect(FakePeer.last.close).toHaveBeenCalled();
		expect(preview.srcObject).toBeNull();
		const before = seen;
		FakePeer.last.go('failed');
		expect(seen).toBe(before);
	});

	it('but not while a dropped link may still heal', async () => {
		await start();
		await connect();
		FakePeer.last.go('disconnected');
		expect(seen).toMatchObject({ stage: 'lost', ended: false });
		expect(live()).toEqual(['main']);
		FakePeer.last.go('connected');
		expect(seen).toMatchObject({ stage: 'connected', ended: false });
		FakePeer.last.go('failed');
		expect(seen).toMatchObject({ stage: 'lost', ended: true });
		expect(live()).toEqual([]);
	});

	it('and blames the network when it never connected', async () => {
		await start();
		handlers['camlink:signal']({ kind: 'offer', sdp: HOME });
		await settle();
		FakePeer.last.go('failed');
		expect(seen).toMatchObject({ stage: 'error', error: 'network', ended: true });
	});
});

describe('PhoneSender camera choice', () => {
	const wide = { id: 'wide', label: 'camera 2, facing back' };
	const main = { id: 'main', label: 'camera 0, facing back', torch: true };

	it('takes the main back camera of an Android phone', async () => {
		cameras = [wide, main];
		await start();
		expect(live()).toEqual(['main']);
		expect(seen.torch).toBe(false);
	});

	it('stays with the browser choice when the main camera does not open or has another name', async () => {
		cameras = [wide, { ...main, broken: true }];
		await start();
		expect(live()).toEqual(['wide']);
		sender.close();
		cameras = [wide, { ...main, label: 'Back Camera' }];
		await start();
		expect(live()).toEqual(['wide']);
	});

	it('leaves the iPhone alone', async () => {
		cameras = [wide, main];
		await start(IPHONE);
		expect(opened.map((o) => o.id)).toEqual(['wide']);
	});
});

describe('PhoneSender frame times without a track processor (Safari)', () => {
	it('keeps to the clock of the first frame', async () => {
		const stamps: number[] = [];
		(window as any).MediaStreamTrackProcessor = undefined;
		(window as any).VideoFrame = class {
			constructor(_v: any, o: any) {
				stamps.push(o.timestamp);
			}
			close() {}
		};
		let next: any = null;
		preview.requestVideoFrameCallback = (fn: any) => (next = fn);
		await start(IPHONE);
		await connect();
		next(0, { captureTime: 90000, mediaTime: 1 });
		next(0, { mediaTime: 1.017 });
		next(0, { captureTime: 90033, mediaTime: 1.033 });
		expect(stamps).toEqual([90000000, 90033000]);
	});
});

describe('PhoneSender stays in the local network', () => {
	const PUBLIC = '2001:db8:1::5';

	it('uses and tells only local addresses', async () => {
		FakePeer.answer = ['v=0', `c=IN IP6 ${PUBLIC}`, candidate(PUBLIC), candidate('192.168.1.7'), ''].join('\r\n');
		await start();
		handlers['camlink:signal']({ kind: 'offer', sdp: ['v=0', candidate('203.0.113.9'), candidate('192.168.0.21'), ''].join('\r\n') });
		await settle();
		expect(FakePeer.last.remote).not.toContain('203.0.113.9');
		expect(FakePeer.last.remote).toContain('192.168.0.21');
		const answer = sent.find((m) => m.event === 'camlink:signal')?.data.sdp;
		expect(answer).not.toContain(PUBLIC);
		expect(answer).toContain('192.168.1.7');
	});

	it('refuses an offer from outside at once', async () => {
		await start();
		handlers['camlink:signal']({ kind: 'offer', sdp: ['v=0', candidate('203.0.113.9'), ''].join('\r\n') });
		await settle();
		expect(seen).toMatchObject({ stage: 'error', error: 'network', ended: true });
		expect(live()).toEqual([]);
	});

	it('ends a connection whose other end turns out to be outside', async () => {
		await start();
		FakePeer.stats = [
			{ id: 'T', type: 'transport', selectedCandidatePairId: 'P' },
			{ id: 'P', type: 'candidate-pair', localCandidateId: 'L', remoteCandidateId: 'R' },
			{ id: 'L', type: 'local-candidate', address: PUBLIC },
			{ id: 'R', type: 'remote-candidate', candidateType: 'prflx' },
		];
		await connect();
		for (let i = 0; i < 3; i++) {
			await settle();
			expect((sender as any).routeOk).toBe(false);
			jest.advanceTimersByTime(1000);
		}
		await settle();
		expect(seen).toMatchObject({ stage: 'error', error: 'network', ended: true });
		expect(live()).toEqual([]);
	});

	it('asks to join again when the first request got lost', async () => {
		lost = 1;
		await start();
		expect(seen.stage).toBe('joining');
		jest.advanceTimersByTime(3000);
		await settle();
		expect(seen.stage).toBe('connecting');
	});
});

describe('PhoneSender keeps the picture going', () => {
	class FakeEncoder {
		static made: FakeEncoder[] = [];
		static supported: () => Promise<any> = async () => ({ supported: true });
		static isConfigSupported = () => FakeEncoder.supported();
		static broken = false;
		state = 'unconfigured';
		encodeQueueSize = 0;
		encoded = 0;
		constructor(public init: any) {
			FakeEncoder.made.push(this);
		}
		configure() {
			this.state = 'configured';
		}
		encode() {
			if (FakeEncoder.broken) throw new Error('encoder');
			this.encoded++;
		}
		close() {
			this.state = 'closed';
		}
	}
	const feed = async () => {
		const frame = { displayWidth: 1280, displayHeight: 720, close: jest.fn() };
		(sender as any).handleFrame(frame);
		await settle();
		expect(frame.close).toHaveBeenCalled();
	};
	const begin = async () => {
		(window as any).VideoEncoder = FakeEncoder;
		await start();
		handlers['camlink:signal']({ kind: 'offer', sdp: HOME });
		await settle();
		const channel: any = { label: 'video', readyState: 'open', bufferedAmount: 0, send: () => {} };
		FakePeer.last.ondatachannel({ channel });
		channel.onopen();
		FakePeer.last.go('connected');
		await settle();
	};
	beforeEach(() => {
		FakeEncoder.made = [];
		FakeEncoder.broken = false;
		FakeEncoder.supported = async () => ({ supported: true });
	});

	it('with a new encoder after one that threw', async () => {
		await begin();
		await feed();
		await feed();
		expect(FakeEncoder.made[0].encoded).toBe(1);
		FakeEncoder.broken = true;
		await feed();
		FakeEncoder.broken = false;
		await feed();
		await feed();
		expect(FakeEncoder.made).toHaveLength(2);
		expect(FakeEncoder.made[1].encoded).toBe(1);
		expect(FakeEncoder.made[0].state).toBe('closed');
		expect(seen.stage).toBe('connected');
	});

	it('or says so when no encoder works', async () => {
		await begin();
		FakeEncoder.broken = true;
		for (let i = 0; i < 12; i++) await feed();
		expect(seen).toMatchObject({ stage: 'error', error: 'encoder', ended: true });
		expect(live()).toEqual([]);
	});

	it('and leaves no encoder open when it was closed meanwhile', async () => {
		await begin();
		let answer: (a: any) => void = () => {};
		FakeEncoder.supported = () => new Promise((r) => (answer = r));
		await feed();
		sender.close();
		answer({ supported: true });
		await settle();
		expect(FakeEncoder.made.filter((e) => e.state !== 'closed')).toEqual([]);
	});

	it('and says so when the camera frames end with an error', async () => {
		let fail: (e: Error) => void = () => {};
		(window as any).MediaStreamTrackProcessor = class {
			readable = { getReader: () => ({ read: () => new Promise((_r, j) => (fail = j)), cancel: async () => {} }) };
		};
		await begin();
		fail(new Error('camera'));
		await settle();
		expect(seen).toMatchObject({ stage: 'error', error: 'camera', ended: true });
	});
});

describe('PhoneSender and the QR it used', () => {
	it.each([[false, 1], [true, 0]])('sends no late answer once it was closed (closed: %s)', async (closed, answersSent) => {
		FakePeer.gathering = 'gathering';
		await start();
		handlers['camlink:signal']({ kind: 'offer', sdp: HOME });
		await settle();
		if (closed) sender.close();
		jest.advanceTimersByTime(4000);
		await settle();
		expect(sent.filter((s) => s.event === 'camlink:signal')).toHaveLength(answersSent);
	});

	it('hears an offer that comes before the answer to its request', async () => {
		lost = 1;
		await start();
		handlers['camlink:signal']({ kind: 'offer', sdp: HOME });
		jest.advanceTimersByTime(3000);
		await settle();
		expect(FakePeer.last.remote).toContain('192.168.0.21');
		expect(seen.stage).toBe('connecting');
	});

	it('knows that the QR is spent once it joined', async () => {
		answers['camlink:join'] = { error: 'failed' };
		await start();
		expect(seen).toMatchObject({ stage: 'error', error: 'network', used: false });
		answers['camlink:join'] = { ok: true };
		await start();
		jest.advanceTimersByTime(15001);
		expect(seen).toMatchObject({ stage: 'error', error: 'network', used: true });
	});
});

describe('PhoneSender without the local network permission', () => {
	afterEach(() => {
		mockLocal.allowed = true;
	});

	it('still tries, and names the permission when the connection fails', async () => {
		mockLocal.allowed = false;
		await start();
		expect(seen.stage).toBe('connecting');
		jest.advanceTimersByTime(15001);
		expect(seen).toMatchObject({ stage: 'error', error: 'local_network', ended: true });
	});
});
