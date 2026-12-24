import { ClipRecorder } from '../clip/recorder';
import { clipDay, clipFileName, clipName } from '../clip/names';
import { ClipConfig, PacketRing, parameterSets } from '../clip/packets';

const config: ClipConfig = { codec: 'avc1.42001f', width: 1280, height: 720, description: null };
const packet = (seq: number, key = false) => ({ seq, key, ts: seq * 1e5, data: new Uint8Array(1), config });

describe('clip file names', () => {
	it('names a clip by its time', () => {
		expect(clipName({ time: 12.345 })).toBe('12.34');
		expect(clipName({ time: 9 })).toBe('9.00');
		expect(clipName({ time: 62.34 })).toBe('1.02.34');
		expect(clipName({ time: 3723.4 })).toBe('1.02.03.40');
		expect(clipName({ time: 14.34, raw_time: 12.34, plus_two: true })).toBe('14.34+');
		expect(clipName({ time: -1, raw_time: 12.34, dnf: true })).toBe('DNF (12.34)');
	});

	it('does not lose a hundredth to floating point', () => {
		for (let cs = 1; cs < 6000; cs++) {
			const want = `${Math.floor(cs / 100)}.${String(cs % 100).padStart(2, '0')}`;
			expect(clipName({ time: cs / 100 })).toBe(want);
		}
	});

	it('numbers the same time again', () => {
		expect(clipFileName('12.34', 1)).toBe('12.34.mp4');
		expect(clipFileName('12.34', 2)).toBe('12.34 (2).mp4');
	});

	it('takes the day from local time', () => {
		expect(clipDay(new Date(2026, 11, 3, 0, 5).getTime())).toBe('2026-12-03');
	});
});

describe('PacketRing', () => {
	it('starts on a key frame and drops whole groups past the window', () => {
		const ring = new PacketRing(1e6);
		ring.push(packet(0));
		expect(ring.lastTs).toBeNull();
		for (let i = 1; i <= 40; i++) ring.push(packet(i, i % 10 === 1));
		const all = ring.from(-Infinity);
		expect(all[0].key).toBe(true);
		expect(all[0].seq).toBe(21);
		expect(ring.from(3.5e6)[0].seq).toBe(31);
		expect(ring.tsOf(25)).toBe(25e5);
		expect(ring.tsOf(5)).toBeNull();
	});

	it('does not keep frames whose time stands still', () => {
		const ring = new PacketRing(1e6);
		for (let i = 0; i < 2000; i++) ring.push({ ...packet(0, i % 10 === 0), seq: i });
		expect(ring.from(-Infinity)).toHaveLength(1);
	});
});

it('reads the parameter sets out of an avcC box', () => {
	const avcC = new Uint8Array([1, 0x42, 0, 0x1f, 0xff, 0xe1, 0, 3, 0x67, 1, 2, 1, 0, 2, 0x68, 9]);
	expect(Array.from(parameterSets(avcC))).toEqual([0, 0, 0, 3, 0x67, 1, 2, 0, 0, 0, 2, 0x68, 9]);
});

describe('ClipRecorder', () => {
	const snap = (state: string, armMs = 0): any => ({ state, armMs, startT: null, pendingStopT: null, stopRunMs: 0, pads: null, palms: [] });
	const result = (t: number, id: number, s: any, events: any[] = []): any => ({ t, id, ms: 5, hands: [], events, snap: s, nextMs: 0 });
	const worker = () => ({ sent: [] as any[], onmessage: null as any, onerror: null as any, terminate: jest.fn(), postMessage(m: any) { this.sent.push(m); } });
	const types = (w: any) => w.sent.map((m: any) => m.type);

	beforeEach(() => (jest.useFakeTimers as any)({ doNotFake: ['performance'] }));
	afterEach(() => jest.useRealTimers());

	function phoneSolve(rec: ClipRecorder): void {
		rec.result(result(1000, 60, snap('idle', 100)));
		rec.result(result(1300, 78, snap('ready')));
		rec.timerStarted(5000);
		rec.result(result(2100, 126, snap('solving'), [{ type: 'start', t: 2000, frame: 120 }]));
		rec.timerEnded();
	}

	it('starts from before the hands settled and saves under the solve time', () => {
		const w = worker();
		const rec = new ClipRecorder({} as any, () => w as any);
		phoneSolve(rec);
		rec.solveSaved({ started_at: 5000, time: 12.34 });
		expect(types(w)).toEqual(['folder', 'start', 'end', 'save']);
		expect(w.sent[1]).toMatchObject({ seq: 120, leadMs: 1100 + 500 });
		expect(w.sent[3]).toMatchObject({ id: w.sent[1].id, name: '12.34' });
		jest.advanceTimersByTime(20000);
		expect(types(w)).not.toContain('discard');
	});

	it('caps the lead when the hands rest for long', () => {
		const w = worker();
		const rec = new ClipRecorder({} as any, () => w as any);
		rec.result(result(1000, 60, snap('ready')));
		rec.timerStarted(5000);
		rec.result(result(61000, 3660, snap('solving'), [{ type: 'start', t: 60900, frame: 3654 }]));
		expect(w.sent[1].leadMs).toBe(5000);
	});

	it('drops an attempt nobody saved', () => {
		const w = worker();
		const rec = new ClipRecorder({} as any, () => w as any);
		phoneSolve(rec);
		rec.solveSaved({ started_at: 4000, time: 9 });
		jest.advanceTimersByTime(20000);
		expect(types(w)).toEqual(['folder', 'start', 'end', 'discard']);
	});

	it('ignores a start the timer did not take', () => {
		const w = worker();
		const rec = new ClipRecorder({} as any, () => w as any);
		rec.result(result(2100, 126, snap('solving'), [{ type: 'start', t: 2000, frame: 120 }]));
		expect(types(w)).toEqual(['folder']);
	});

	const throwing = () => {
		const w: any = worker();
		const rec = new ClipRecorder({} as any, () => w);
		w.postMessage = () => {
			throw new Error('DataCloneError');
		};
		const errors: string[] = [];
		rec.onError = (e) => {
			errors.push(e);
			throw new Error('a listener that throws too');
		};
		return { rec, errors };
	};
	const stream: any = {
		getVideoTracks: () => {
			throw new Error('no tracks');
		},
	};
	const calls: [string, (r: ClipRecorder) => void][] = [
		['phoneConfig', (r) => r.phoneConfig({ codec: 'avc1.42001f' })],
		['phoneFrame', (r) => r.phoneFrame(1, true, 0, new Uint8Array(1))],
		['phoneReset', (r) => r.phoneReset()],
		['result', (r) => { r.timerStarted(1); r.result(result(1, 1, snap('solving'), [{ type: 'start', t: 1, frame: 1 }])); }],
		['result with a broken stream', (r) => { r.localStream(stream); r.result(result(1, 1, snap('ready'))); }],
		['result without a snapshot', (r) => r.result({ events: [] } as any)],
		['localStream', (r) => { r.localStream({ getVideoTracks: () => [{ readyState: 'live', getSettings: () => ({}) }] } as any); r.result(result(1, 1, snap('ready'))); r.localStream(null); }],
	];
	it.each(calls)('%s never throws and gives up when it keeps failing', (_name, call) => {
		const { rec, errors } = throwing();
		expect(() => call(rec)).not.toThrow();
		expect(errors).toEqual(['write']);
		for (let i = 0; i < 9; i++) {
			expect(() => call(rec)).not.toThrow();
			expect(() => rec.result(result(1, 1, snap('idle')))).not.toThrow();
		}
		expect(errors).toEqual(['write', 'write', 'stopped']);
	});

	it('starts over after its worker broke, and records the next solve', () => {
		const made: any[] = [];
		const rec = new ClipRecorder({} as any, () => (made.push(worker()), made[made.length - 1]));
		const errors: string[] = [];
		rec.onError = (e) => errors.push(e);
		rec.phoneConfig({ codec: 'avc1.42001f' });
		rec.timerStarted(5000);
		rec.result(result(2100, 126, snap('solving'), [{ type: 'start', t: 2000, frame: 120 }]));
		made[0].onerror();
		expect(errors).toEqual(['write']);
		// Not in the middle of the solve it lost.
		rec.result(result(2200, 132, snap('solving')));
		expect(made).toHaveLength(1);
		rec.timerEnded();
		phoneSolve(rec);
		rec.solveSaved({ started_at: 5000, time: 12.34 });
		expect(made).toHaveLength(2);
		expect(types(made[1])).toEqual(['folder', 'config', 'start', 'end', 'save']);
		// A late word of the broken worker is not about this one.
		made[0].onerror();
		expect(errors).toEqual(['write']);
	});

	it('counts only failures in a row', () => {
		const made: any[] = [];
		const rec = new ClipRecorder({} as any, () => (made.push(worker()), made[made.length - 1]));
		const errors: string[] = [];
		rec.onError = (e) => errors.push(e);
		for (let i = 0; i < 6; i++) {
			made[i].onerror();
			rec.result(result(1, 1, snap('idle')));
			made[i + 1].onmessage({ data: { type: 'saved', id: 1, name: '1.00.mp4' } });
		}
		expect(errors).toEqual(Array(6).fill('write'));
	});
});
