import {jsPDF} from 'jspdf';
import qrcode from 'qrcode-generator';
import {redeemPath} from '../../shared/promo_code';
import {ensureRobotoFont} from './cubes/pdf_font';

export interface GiftCard {
	code: string;
	days: number;
}

export interface GiftCardsOptions {
	competitionName: string;
	audience: 'family' | 'staff';
	cards: GiftCard[];
	/** Last day the cards work, printed as is. Null = the codes do not expire. */
	useBy: Date | null;
}

// A QR is read by any phone camera, so it carries the live address whatever site made it.
const SITE = 'https://zktimer.app';

const PAGE_W = 210;
const PAGE_H = 297;
const COLS = 2;
const ROWS = 5;
const CARD_W = 95;
const CARD_H = 55;
const LEFT = (PAGE_W - COLS * CARD_W) / 2;
const TOP = (PAGE_H - ROWS * CARD_H) / 2;
const PAD = 6;
const QR_SIZE = 31;
const TEXT_W = CARD_W - PAD * 3 - QR_SIZE;

// The cards are handed out at competitions abroad and stay English in every app language.
const COPY = {
	family: 'Follow up to 5 competitors on your phone and get a notification when a result comes in.',
	staff: 'Thank you for helping run this competition.',
};

export function giftCardUrl(code: string): string {
	return `${SITE}${redeemPath(code)}`;
}

function drawQr(pdf: jsPDF, text: string, x: number, y: number, size: number) {
	const qr = qrcode(0, 'M');
	qr.addData(text);
	qr.make();
	const count = qr.getModuleCount();
	const cell = size / count;
	pdf.setFillColor('#000000');
	for (let row = 0; row < count; row++) {
		// One rectangle per run: separate squares leave hairline gaps in some viewers.
		for (let col = 0; col < count; col++) {
			if (!qr.isDark(row, col)) continue;
			const start = col;
			while (col + 1 < count && qr.isDark(row, col + 1)) col++;
			pdf.rect(x + start * cell, y + row * cell, (col - start + 1) * cell, cell + 0.01, 'F');
		}
	}
}

function drawCard(pdf: jsPDF, font: string, opts: GiftCardsOptions, card: GiftCard, x: number, y: number) {
	const left = x + PAD;
	let line = y + PAD + 3.5;

	// The name gets two lines; a longer one goes smaller instead of losing its end.
	pdf.setFont(font, 'bold');
	let size = 11;
	pdf.setFontSize(size);
	let name: string[] = pdf.splitTextToSize(opts.competitionName, TEXT_W);
	while (name.length > 2 && size > 7) {
		size -= 0.5;
		pdf.setFontSize(size);
		name = pdf.splitTextToSize(opts.competitionName, TEXT_W);
	}
	pdf.setTextColor('#111111');
	for (const part of name.slice(0, 2)) {
		pdf.text(part, left, line);
		line += 4.4;
	}

	pdf.setFontSize(9);
	pdf.text(`${card.days} days of ZKT Timer Pro`, left, line + 0.8);
	line += 5.4;

	pdf.setFont(font, 'normal');
	pdf.setFontSize(7.5);
	pdf.setTextColor('#333333');
	pdf.text(pdf.splitTextToSize(COPY[opts.audience], TEXT_W), left, line);

	const bottom = y + CARD_H - PAD;
	pdf.setFont(font, 'bold');
	pdf.setFontSize(15);
	pdf.setTextColor('#111111');
	pdf.text(card.code, left, bottom - 7.6);

	pdf.setFont(font, 'normal');
	pdf.setFontSize(7);
	pdf.setTextColor('#333333');
	pdf.text('Scan, or enter the code at zktimer.app/redeem', left, bottom - 3.4);
	const until = opts.useBy
		? `Works once, until ${opts.useBy.toLocaleDateString('en-GB', {
				day: 'numeric',
				month: 'long',
				year: 'numeric',
				timeZone: 'UTC',
		  })}`
		: 'Works once';
	pdf.text(until, left, bottom);

	drawQr(pdf, giftCardUrl(card.code), x + CARD_W - PAD - QR_SIZE, y + PAD, QR_SIZE);
}

/** A4 sheets of cards to cut along the dashed lines, ten to a page. */
export async function buildGiftCardsPdf(opts: GiftCardsOptions): Promise<jsPDF> {
	const pdf = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
	const font = await ensureRobotoFont(pdf);
	const perPage = COLS * ROWS;

	opts.cards.forEach((card, i) => {
		const slot = i % perPage;
		if (i > 0 && slot === 0) pdf.addPage();
		const x = LEFT + (slot % COLS) * CARD_W;
		const y = TOP + Math.floor(slot / COLS) * CARD_H;
		pdf.setDrawColor('#999999');
		pdf.setLineWidth(0.2);
		pdf.setLineDashPattern([1.5, 1.5], 0);
		pdf.rect(x, y, CARD_W, CARD_H);
		pdf.setLineDashPattern([], 0);
		drawCard(pdf, font, opts, card, x, y);
	});

	return pdf;
}
