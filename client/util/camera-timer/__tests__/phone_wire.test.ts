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

	it('turns iPhone sensor frames by the screen angle (measured 2026-11-08)', () => {
		expect(frameRotation(null, true, 1280, 720, 90)).toBe(0); // landscape, top to the left
		expect(frameRotation(null, true, 1280, 720, 270)).toBe(180); // landscape the other way
		expect(frameRotation(null, true, 1280, 720, 0)).toBe(90); // portrait
	});

	it('leaves other unlabelled frames alone', () => {
		expect(frameRotation(null, false, 1280, 720, 90)).toBe(0);
	});
});

describe('PhoneClock', () => {
	it('maps capture times by the least delayed frame, so durations stay exact', () => {
		const c = new PhoneClock();
		// phone clock 5000 ms behind, trips of 30, 12, 20 ms
		const a = c.toLocal(1000, 6030);
		const b = c.toLocal(1016, 6028);
		const d = c.toLocal(1033, 6053);
		expect(a).toBe(6030);
		expect(b).toBe(6028);
		expect(d).toBe(6045);
		expect(d - b).toBe(17);
	});

	it('starts over after a reset', () => {
		const c = new PhoneClock();
		c.toLocal(0, 10);
		c.reset();
		expect(c.toLocal(0, 50)).toBe(50);
	});
});
