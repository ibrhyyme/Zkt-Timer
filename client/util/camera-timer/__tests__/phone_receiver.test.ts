import { packConfig, packFrame } from '../phone/wire';

const sent: { event: string; data?: any }[] = [];
const handlers: Record<string, (data?: any) => void> = {};
const mockAnswer = { create: true, made: 0 };
jest.mock('../../socket/socketio', () => ({
	socketClient: () => ({
		on: (event: string, fn: any) => (handlers[event] = fn),
		off: () => {},
		emit: (event: string, data: any) => sent.push({ event, data }),
		timeout: (ms: number) => ({
			emit: (event: string, ack: any) => {
				sent.push({ event });
				if (mockAnswer.create) ack(null, { token: String(++mockAnswer.made).padStart(22, 'T'), ttl: 600 });
				else setTimeout(() => ack(new Error('timeout')), ms);
			},
		}),
	}),
}));

import { PhoneReceiver } from '../phone/receiver';

class FakeDecoder {
	static made: FakeDecoder[] = [];
	state = 'unconfigured';
	decoded: any[] = [];
	constructor(private init: any) {
		FakeDecoder.made.push(this);
	}
	static bad = false;
	decodeQueueSize = 0;
	configure() {
		if (FakeDecoder.bad) throw new TypeError('bad config');
		this.state = 'configured';
	}
	decode(chunk: any) {
		this.decoded.push(chunk);
		this.init.output({ timestamp: chunk.timestamp, close: () => {} });
	}
	close() {
		this.state = 'closed';
	}
	fail() {
		this.state = 'closed';
		this.init.error(new Error('decoder lost'));
	}
}

class FakePeer {
	static last: FakePeer;
	connectionState = 'new';
	iceGatheringState = 'complete';
	signalingState = 'have-local-offer';
	static offer = '';
	static stats: any[] = [];
	localDescription = { sdp: FakePeer.offer };
	remote = '';
	close = jest.fn();
	getStats = async () => new Map(FakePeer.stats.map((x) => [x.id, x]));
	channels: Record<string, any> = {};
	onconnectionstatechange: any = null;
	constructor() {
		FakePeer.last = this;
	}
	createDataChannel(label: string) {
		return (this.channels[label] = { label, readyState: 'open', send: jest.fn() });
	}
	async createOffer() {
		return {};
	}
	async setLocalDescription() {}
	async setRemoteDescription(d: any) {
		this.remote = d.sdp;
	}
	go(state: string) {
		this.connectionState = state;
		this.onconnectionstatechange?.();
	}
}

const candidate = (address: string) => `a=candidate:1 1 udp 2113937151 ${address} 50000 typ host`;
const HOME = ['v=0', candidate('192.168.0.21'), ''].join('\r\n');
const OUTSIDE = ['v=0', candidate('203.0.113.7'), ''].join('\r\n');
const pair = (remote: string) => [
	{ id: 't', type: 'transport', selectedCandidatePairId: 'p' },
	{ id: 'p', type: 'candidate-pair', localCandidateId: 'l', remoteCandidateId: 'r' },
	{ id: 'l', type: 'local-candidate', candidateType: 'host', address: '192.168.0.21' },
	{ id: 'r', type: 'remote-candidate', candidateType: 'prflx', address: remote },
];
const settle = async () => {
	for (let i = 0; i < 20; i++) await Promise.resolve();
};
const connected = async () => {
	FakePeer.last.go('connected');
	await settle();
};

const saved: Record<string, any> = {};
let receiver: PhoneReceiver;
let frames: number[];

beforeEach(async () => {
	(jest.useFakeTimers as any)({ doNotFake: ['performance'] });
	sent.length = 0;
	mockAnswer.create = true;
	FakeDecoder.made = [];
	FakeDecoder.bad = false;
	FakePeer.offer = HOME;
	FakePeer.stats = pair('192.168.1.9');
	const g: any = global;
	for (const k of ['window', 'RTCPeerConnection']) saved[k] = Object.getOwnPropertyDescriptor(g, k);
	Object.defineProperty(g, 'window', { value: { VideoDecoder: FakeDecoder, EncodedVideoChunk: class { constructor(o: any) { Object.assign(this, o); } } }, configurable: true });
	Object.defineProperty(g, 'RTCPeerConnection', { value: FakePeer, configurable: true });
	frames = [];
	receiver = new PhoneReceiver();
	receiver.onFrame = (_f, _t, id) => frames.push(id);
	receiver.start();
	handlers['camlink:joined']();
	await settle();
});

afterEach(() => {
	receiver.close();
	jest.useRealTimers();
	for (const k of Object.keys(saved)) saved[k] ? Object.defineProperty(global, k, saved[k]) : delete (global as any)[k];
});

const config = packConfig({ codec: 'avc1.42001f', codedWidth: 1280, codedHeight: 720 });
const arrive = (...bufs: ArrayBuffer[]) => bufs.forEach((data) => FakePeer.last.channels.video.onmessage({ data }));
const frame = (seq: number, key = false) => packFrame(seq, key, seq * 33333, new Uint8Array([1]))[0];
const commands = () => FakePeer.last.channels.ctl.send.mock.calls.map((c: any[]) => JSON.parse(c[0]).type);

describe('PhoneReceiver', () => {
	it('decodes again from the next key frame after its decoder died, without a new config from the phone', async () => {
		await connected();
		arrive(config, frame(0, true), frame(1));
		expect(frames).toEqual([0, 1]);
		FakeDecoder.made[0].fail();
		expect(commands()).toContain('keyframe');
		arrive(frame(2), frame(3, true), frame(4));
		expect(FakeDecoder.made).toHaveLength(2);
		expect(frames).toEqual([0, 1, 3, 4]);
	});

	it('does not ask for key frames over and over when a decoder never works', async () => {
		await connected();
		arrive(config);
		FakeDecoder.made[0].fail();
		expect(commands()).not.toContain('keyframe');
	});

	it('shows a new QR after the socket came back, even when the server missed the first request', () => {
		receiver.repair();
		const before = receiver.status.token;
		mockAnswer.create = false;
		handlers['connect']();
		expect(receiver.status.token).toBeNull();
		mockAnswer.create = true;
		jest.advanceTimersByTime(2000);
		expect(receiver.status.token).toMatch(/^T/);
		expect(receiver.status.token).not.toBe(before);
	});

	it('gives up on a phone that joined and never connected', () => {
		expect(receiver.status.stage).toBe('connecting');
		jest.advanceTimersByTime(14000);
		expect(receiver.status.stage).toBe('connecting');
		jest.advanceTimersByTime(1001);
		expect(receiver.status.stage).toBe('lost');
		expect(FakePeer.last.close).toHaveBeenCalled();
	});

	it('does not time out a phone that connected', async () => {
		await connected();
		jest.advanceTimersByTime(60000);
		expect(receiver.status.stage).toBe('connected');
	});

	it('ends the link on a message it cannot read', async () => {
		const text = (json: string) => {
			const body = new TextEncoder().encode(json);
			const b = new Uint8Array(24 + body.length);
			b[0] = 2;
			b.set(body, 24);
			return b.buffer;
		};
		for (const bad of ['hello' as any, text('{'), text('null'), packConfig({ codec: 'avc1.42001f', description: '***' })]) {
			receiver.repair();
			handlers['camlink:joined']();
			await settle();
			await connected();
			expect(() => arrive(bad)).not.toThrow();
			expect(receiver.status.stage).toBe('lost');
			expect(FakePeer.last.close).toHaveBeenCalled();
		}
	});

	it('ends the link when the decoder refuses the phone settings', async () => {
		await connected();
		FakeDecoder.bad = true;
		arrive(config);
		expect(receiver.status.stage).toBe('lost');
		expect(FakePeer.last.close).toHaveBeenCalled();
	});

	it('ends the link when no decoder ever gives a picture', async () => {
		await connected();
		jest.spyOn(FakeDecoder.prototype, 'decode').mockImplementation(function (this: any) {
			this.fail();
		});
		arrive(config, frame(0, true), frame(1, true), frame(2, true), frame(3, true));
		jest.restoreAllMocks();
		expect(receiver.status.stage).toBe('lost');
	});

	it('does not pile frames up in a decoder that falls behind', async () => {
		await connected();
		arrive(config, frame(0, true), frame(1));
		const d = FakeDecoder.made[0];
		d.decodeQueueSize = 900;
		arrive(frame(2), frame(3), frame(4, true));
		expect(d.decoded).toHaveLength(2);
		expect(commands().filter((c: string) => c === 'keyframe')).toHaveLength(1);
		d.decodeQueueSize = 0;
		arrive(frame(5), frame(6, true), frame(7));
		expect(frames).toEqual([0, 1, 6, 7]);
	});

	it('loses no frame of a burst after a stall', async () => {
		await connected();
		const inside: any[] = [];
		jest.spyOn(FakeDecoder.prototype, 'decode').mockImplementation((chunk: any) => void inside.push(chunk));
		arrive(config);
		for (let i = 0; i < 700; i++) arrive(frame(i, i === 0));
		jest.restoreAllMocks();
		for (const chunk of inside) FakeDecoder.made[0].decode(chunk);
		expect(frames).toHaveLength(700);
	});

	it('takes a connection that settles inside the local network after a moment', async () => {
		FakePeer.stats = pair('100.64.0.9');
		FakePeer.last.go('connected');
		arrive(config, frame(0, true));
		await settle();
		expect(frames).toEqual([]);
		FakePeer.stats = pair('192.168.1.9');
		jest.advanceTimersByTime(1000);
		await settle();
		arrive(frame(1));
		expect(frames).toEqual([0, 1]);
		expect(receiver.status.stage).toBe('connected');
	});

	it('tells the phone only local addresses and takes only local ones', async () => {
		FakePeer.offer = ['v=0', candidate('192.168.0.21'), candidate('203.0.113.7'), ''].join('\r\n');
		receiver.repair();
		handlers['camlink:joined']();
		await settle();
		const offer = sent.filter((x) => x.event === 'camlink:signal').pop();
		expect(offer!.data.sdp).toContain('192.168.0.21');
		expect(offer!.data.sdp).not.toContain('203.0.113.7');
		handlers['camlink:signal']({ kind: 'answer', sdp: [HOME, candidate('198.51.100.9')].join('\r\n') });
		await settle();
		expect(FakePeer.last.remote).toContain('192.168.0.21');
		expect(FakePeer.last.remote).not.toContain('198.51.100.9');
	});

	it('refuses an answer from outside', async () => {
		handlers['camlink:signal']({ kind: 'answer', sdp: OUTSIDE });
		await settle();
		expect(FakePeer.last.remote).toBe('');
		expect(receiver.status.stage).toBe('lost');
	});

	it('shows nothing from a connection whose other end is outside', async () => {
		FakePeer.stats = pair('203.0.113.7');
		FakePeer.last.go('connected');
		arrive(config, frame(0, true));
		for (let i = 0; i < 3; i++) {
			await settle();
			expect(frames).toEqual([]);
			jest.advanceTimersByTime(1000);
		}
		await settle();
		expect(frames).toEqual([]);
		expect(receiver.status.stage).toBe('lost');
		expect(FakePeer.last.close).toHaveBeenCalled();
	});

	it('keeps what arrived before the check was done', async () => {
		FakePeer.last.go('connected');
		arrive(config, frame(0, true), frame(1));
		await settle();
		arrive(frame(2));
		expect(frames).toEqual([0, 1, 2]);
	});

	it('notices a connection that moves outside later', async () => {
		await connected();
		FakePeer.stats = pair('203.0.113.7');
		jest.advanceTimersByTime(1000);
		await settle();
		expect(receiver.status.stage).toBe('lost');
	});

	it('knows at once that the phone closed the link, and keeps the recorded video', async () => {
		receiver.recordVideo(60000);
		await connected();
		arrive(config, frame(0, true));
		FakePeer.last.channels.ctl.onclose();
		expect(receiver.status.stage).toBe('lost');
		expect(receiver.exportVideo()).not.toBeNull();
	});

	it('closes a failed connection but lets a dropped one heal', async () => {
		await connected();
		FakePeer.last.go('disconnected');
		expect(receiver.status.stage).toBe('lost');
		expect(FakePeer.last.close).not.toHaveBeenCalled();
		FakePeer.last.go('connected');
		expect(receiver.status.stage).toBe('connected');
		FakePeer.last.go('failed');
		expect(receiver.status.stage).toBe('lost');
		expect(FakePeer.last.close).toHaveBeenCalled();
	});

	it('does not write an old connection error over a new QR', async () => {
		let fail: (e: Error) => void = () => {};
		FakePeer.last.setRemoteDescription = () => new Promise((_r, j) => (fail = j));
		handlers['camlink:signal']({ kind: 'answer', sdp: HOME });
		await settle();
		receiver.repair();
		fail(new Error('closed'));
		await settle();
		expect(receiver.status.stage).toBe('pairing');
	});
});
