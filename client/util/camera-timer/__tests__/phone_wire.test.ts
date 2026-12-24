import { codecCandidates, frameRotation, isAppleWebKit, packConfig, packFrame, PhoneClock, PIECE, Reassembler, targetBitrate, fromB64, toB64 } from '../phone/wire';

describe('phone wire format', () => {
	it('splits a big frame into pieces and joins it back with its capture time', () => {
		const data = new Uint8Array(PIECE * 2 + 123).map((_, i) => i % 251);
		const pieces = packFrame(7, true, 1234567.25, data);
		expect(pieces).toHaveLength(3);
		const asm = new Reassembler();
		expect(asm.push(pieces[0], 1)).toBeNull();
		expect(asm.push(pieces[1], 2)).toBeNull();
		const m = asm.push(pieces[2], 3);
		expect(m).toEqual({ kind: 'frame', seq: 7, key: true, tsUs: 1234567.25, data, arrival: 3 });
	});

	it('passes a small frame and a decoder config', () => {
		const asm = new Reassembler();
		const cfg = { codec: 'avc1.42001f', codedWidth: 1280, codedHeight: 720, description: toB64(new Uint8Array([1, 2, 3])) };
		expect(asm.push(packConfig(cfg), 0)).toEqual({ kind: 'config', config: cfg });
		const m = asm.push(packFrame(8, false, 99, new Uint8Array([5, 6]))[0], 10);
		expect(m && m.kind === 'frame' && Array.from(m.data)).toEqual([5, 6]);
		expect(Array.from(fromB64(cfg.description))).toEqual([1, 2, 3]);
	});

	it('drops a frame whose first piece is missing', () => {
		const pieces = packFrame(3, false, 1, new Uint8Array(PIECE + 1));
		const asm = new Reassembler();
		expect(asm.push(pieces[1], 0)).toBeNull();
	});

	it('picks codecs and bitrates by platform and size', () => {
		expect(codecCandidates(1280, 720, 60, true)[0]).toBe('avc1.640020');
		expect(codecCandidates(1280, 720, 30, false)[0]).toBe('avc1.42001f');
		expect(targetBitrate(1280, 720, 60)).toBe(3500000);
		expect(targetBitrate(1920, 1080, 30)).toBe(5000000);
	});

	it('knows an iPhone', () => {
		expect(isAppleWebKit('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/18.7 Mobile/15E148 Safari/604.1')).toBe(true);
		expect(isAppleWebKit('Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 Chrome/156.0 Mobile Safari/537.36')).toBe(false);
	});
});

describe('frameRotation', () => {
	it('uses the frame label when there is one', () => {
		expect(frameRotation(270, false, 1280, 720, 0)).toBe(270);
		expect(frameRotation(-90, true, 1280, 720, 90)).toBe(270);
	});

	it('turns iPhone sensor frames by the screen angle', () => {
		expect(frameRotation(null, true, 1280, 720, 90)).toBe(0); // landscape, top to the left
		expect(frameRotation(null, true, 1280, 720, 270)).toBe(180); // landscape the other way
		expect(frameRotation(null, true, 1280, 720, 0)).toBe(90); // portrait
	});

	it('leaves other unlabelled frames alone', () => {
		expect(frameRotation(null, false, 1280, 720, 90)).toBe(0);
	});
});

describe('PhoneClock', () => {
	it('keeps the time between two frames equal to the time between their captures, however late the first frames came', () => {
		const c = new PhoneClock();
		// phone clock 5000 ms behind; the first frames wait 400 ms, then the trip settles at 10 ms
		const start = c.toLocal(1000, 6400);
		c.toLocal(1033, 6300);
		c.toLocal(5000, 10010);
		const stop = c.toLocal(11000, 16012);
		expect(stop - start).toBe(10000);
	});

	it('gives the distance from its fixed offset to the least delayed frame as the shift', () => {
		const c = new PhoneClock();
		expect(c.shift).toBe(0);
		const t = c.toLocal(1000, 6400);
		expect(c.shift).toBe(0);
		c.toLocal(1033, 6045);
		c.toLocal(1066, 6096);
		// the first frame's own capture instant on this page's clock, give or take the shortest trip
		expect(t + c.shift).toBe(6012);
	});

	it('follows a phone clock that runs slower than this one', () => {
		const c = new PhoneClock();
		// 100 ppm slow for an hour: 360 ms behind at the end, 10 ms trips throughout
		let t = 0;
		let arrival = 0;
		for (let ms = 0; ms <= 3600000; ms += 1000) {
			arrival = ms + 10;
			t = c.toLocal(ms * (1 - 100e-6), arrival);
		}
		const lag = arrival - (t + c.shift);
		expect(lag).toBeGreaterThanOrEqual(0);
		expect(lag).toBeLessThan(10);
	});

	it('starts over after a reset', () => {
		const c = new PhoneClock();
		c.toLocal(0, 10);
		c.toLocal(10, 15);
		c.reset();
		expect(c.toLocal(0, 50)).toBe(50);
		expect(c.shift).toBe(0);
	});
});

describe('a phone that sends rubbish', () => {
	const piece = (total: number) => {
		const b = packFrame(1, true, 1, new Uint8Array([1]))[0];
		new DataView(b).setUint32(20, total, true);
		return b;
	};

	it('cannot make the desktop reserve more than a real frame needs', () => {
		expect(() => new Reassembler().push(piece(0xffffffff), 0)).toThrow();
		expect(() => new Reassembler().push(piece(5 * 1024 * 1024), 0)).toThrow();
		expect(new Reassembler().push(packFrame(1, true, 1, new Uint8Array(3 * 1024 * 1024))[0], 0)).toBeNull();
	});
});
