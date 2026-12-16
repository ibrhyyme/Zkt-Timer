import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';
import {buildGiftCardsPdf, giftCardUrl} from '../gift_cards_pdf';

const cards = Array.from({length: 23}, (_, i) => ({code: `K7QM-3X${i + 22}`, days: 90}));

it('prints every code once, ten to a page', async () => {
	const pdf = await buildGiftCardsPdf({
		competitionName: 'Test Open 2027',
		audience: 'family',
		cards,
		useBy: new Date('2027-01-17T00:00:00Z'),
	});
	expect(pdf.getNumberOfPages()).toBe(3);
	const text = pdf.output();
	for (const c of cards) expect(text.split(`(${c.code})`)).toHaveLength(2);
	expect(text).toContain('Works once, until 17 January 2027');
});

it('reads back the redeem address from the QR', () => {
	const url = giftCardUrl('K7QM-3XPA');
	expect(url).toBe('https://zktimer.app/redeem?code=K7QM-3XPA');

	const qr = qrcode(0, 'M');
	qr.addData(url);
	qr.make();
	const scale = 4;
	const size = (qr.getModuleCount() + 8) * scale;
	const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const row = Math.floor(y / scale) - 4;
			const col = Math.floor(x / scale) - 4;
			const inside = row >= 0 && col >= 0 && row < qr.getModuleCount() && col < qr.getModuleCount();
			if (inside && qr.isDark(row, col)) pixels.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
		}
	}
	expect(jsQR(pixels, size, size)?.data).toBe(url);
});
