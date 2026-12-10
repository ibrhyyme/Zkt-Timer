import jsQR from 'jsqr';
import { qrMatrix, qrSvg } from '../qr-svg';

// Renders the matrix as a scanner would see it (4 px per module, quiet zone) and reads it back.
function decode(text: string): string | null {
	const m = qrMatrix(text);
	const scale = 4;
	const quiet = 4;
	const n = (m.length + quiet * 2) * scale;
	const rgba = new Uint8ClampedArray(n * n * 4).fill(255);
	for (let y = 0; y < m.length; y++) {
		for (let x = 0; x < m.length; x++) {
			if (!m[y][x]) continue;
			for (let dy = 0; dy < scale; dy++) {
				for (let dx = 0; dx < scale; dx++) {
					const i = (((y + quiet) * scale + dy) * n + (x + quiet) * scale + dx) * 4;
					rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
				}
			}
		}
	}
	const res = jsQR(rgba, n, n);
	return res ? res.data : null;
}

describe('qr-svg', () => {
	const link = 'https://zktimer.app/camera-link#AbCdEfGhIjKlMnOpQrStUv';

	it('reads back the pairing link', () => {
		expect(decode(link)).toBe(link);
	});

	it('reads back texts across every version it supports', () => {
		for (const len of [1, 10, 14, 25, 26, 40, 60, 80, 100, 107, 120, 150, 180]) {
			const text = Array.from({ length: len }, (_, i) => 'aZ9-_#/:.'[i % 9]).join('');
			const size = qrMatrix(text).length;
			expect({ len, size, out: decode(text) }).toEqual({ len, size, out: text });
		}
	});

	it('picks the smallest version that fits', () => {
		expect(qrMatrix('a'.repeat(14)).length).toBe(21);
		expect(qrMatrix('a'.repeat(15)).length).toBe(25);
		expect(qrMatrix(link).length).toBe(33); // version 4
	});

	it('refuses what does not fit', () => {
		expect(() => qrMatrix('a'.repeat(181))).toThrow();
	});

	it('draws an svg with a light background', () => {
		const svg = qrSvg(link);
		expect(svg.startsWith('<svg')).toBe(true);
		expect(svg).toContain('fill="#fff"');
	});
});
