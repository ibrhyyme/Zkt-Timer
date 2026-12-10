import { parseRing, VideoRing } from '../phone/video_ring';

const bytes = (n: number) => new Uint8Array([n, n + 1, n + 2]);

describe('phone video ring', () => {
	it('starts on a key frame with its config and reads back', () => {
		const ring = new VideoRing(60000);
		ring.push(0, true, 0, 5, bytes(0)); // before any config: not decodable, dropped
		ring.setConfig('{"codec":"avc1.640020"}');
		ring.push(1, false, 16000, 20, bytes(1)); // no key frame yet: dropped
		ring.push(2, true, 33000, 40, bytes(2));
		ring.push(3, false, 50000, 60, bytes(3));
		const recs = parseRing(ring.toBytes());
		expect(recs).toEqual([
			{ type: 'config', config: { codec: 'avc1.640020' } },
			{ type: 'frame', seq: 2, key: true, tsUs: 33000, arrivalMs: 40, data: bytes(2) },
			{ type: 'frame', seq: 3, key: false, tsUs: 50000, arrivalMs: 60, data: bytes(3) },
		]);
	});

	it('drops whole groups of pictures past the window and keeps the config they need', () => {
		const ring = new VideoRing(1000);
		ring.setConfig('{"codec":"a"}');
		ring.push(0, true, 0, 0, bytes(0));
		ring.push(1, false, 500000, 0, bytes(1));
		ring.setConfig('{"codec":"b"}');
		ring.push(2, true, 1000000, 0, bytes(2));
		ring.push(3, false, 1500000, 0, bytes(3));
		// newest 1.5 s, floor 0.5 s: dropping the group at 0 s would leave 0.5 s uncovered
		expect(ring.size).toBe(4);
		ring.push(4, true, 2100000, 0, bytes(4));
		// floor 1.1 s: the group at 1.0 s reaches it, the one at 0 s goes
		const recs = parseRing(ring.toBytes());
		expect(recs.map((r) => (r.type === 'frame' ? r.seq : (r.config as any).codec))).toEqual(['b', 2, 3, 4]);
	});

	it('refuses a file that is not one', () => {
		expect(() => parseRing(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow();
	});
});
