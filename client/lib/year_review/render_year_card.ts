import { hexToRgba, PB_CARD_FONT_FAMILY, PB_CARD_FONT_WEIGHT } from '../pb_share/card_style';
import {
	CARD_FOOTER_H,
	CONTENT_W,
	drawCardFooter,
	drawCardGround,
	fitFont,
	PAD_BOTTOM,
	PAD_TOP,
	PAD_X,
	PB_CARD_HEIGHT,
	PB_CARD_WIDTH,
	PbCardLook,
	setSpacing,
} from '../pb_share/render_card';

/**
 * The year in review as one story picture (1080x1920), drawn like the result share card: the
 * same ground, face, colours, footer and templates, so a user's look carries over. Top to
 * bottom: the year, the year's word, the solve count and a grid of numbers, then the sections
 * the user picked (best solve, progress, months, calendar, competitions). A section that does
 * not fit is left out, least important first, and reported back so the sheet can say so.
 */

export interface YearCardStat {
	value: string;
	label: string;
	/** A medal's colour, drawn as a dot before the value. */
	color?: string;
}

export interface YearCardBest {
	label: string;
	time: string;
	day: string;
	/** The scramble text, under the time and the net; empty draws none. */
	scramble: string;
	/** The scramble as a flat net; null draws the time alone. */
	image: CanvasImageSource | null;
}

export interface YearCardProgress {
	label: string;
	means: (number | null)[];
	bests: (number | null)[];
	monthLabels: string[];
}

export interface YearCardCalendar {
	label: string;
	year: number;
	/** 0 to 4 per day of the year. */
	levels: number[];
}

export interface YearCardData {
	/** "ZKT 2026", in the caller's capitals. */
	title: string;
	/** The year's word ("Night owl"); empty draws none. */
	subtitle: string;
	total: string;
	totalLabel: string;
	/** Up to six, two to a row. */
	stats: YearCardStat[];
	best: YearCardBest | null;
	progress: YearCardProgress | null;
	/** Twelve counts, January first; null draws no chart. */
	months: number[] | null;
	/** Twelve one-letter month labels. */
	monthLabels: string[];
	calendar: YearCardCalendar | null;
	/** Up to five, one row; null draws none. */
	competitions: YearCardStat[] | null;
	competitionsLabel: string;
	username?: string;
	date: string;
}

export type YearCardSection = 'best' | 'progress' | 'months' | 'calendar' | 'competitions';

export type YearCardLook = Pick<
	PbCardLook,
	'font' | 'bgColor' | 'textColor' | 'accentColor' | 'showName' | 'showDate' | 'background' | 'backgroundImage' | 'avatar' | 'logo'
>;

const MONO = PB_CARD_FONT_FAMILY.mono;
const BEST_SCRAMBLE_SIZE = 24;
const BEST_SCRAMBLE_LINE = 34;
const BEST_SCRAMBLE_LINES = 2;
/** Room under the best solve's time and net for its scramble. */
const BEST_SCRAMBLE_H = 16 + BEST_SCRAMBLE_LINE * BEST_SCRAMBLE_LINES;
const GAP = 52;
const RULE_GAP = 44;
const STAT_ROW_H = 118;
/** Each section's height, its label included. */
const SECTION_H: Record<YearCardSection, number> = {
	best: 250 + BEST_SCRAMBLE_H,
	progress: 220,
	months: 200,
	calendar: 330,
	competitions: 150,
};
/** The height a section adds to the card, its gap included. */
export function yearCardSectionCost(section: YearCardSection): number {
	return GAP + SECTION_H[section];
}

/** What the card drew: sections left out for lack of room, and the room still free. */
export interface YearCardResult {
	dropped: YearCardSection[];
	spare: number;
}

/** Dropped first when the card runs out of room (saved switches or a larger template font). */
const DROP_ORDER: YearCardSection[] = ['calendar', 'best', 'months', 'progress', 'competitions'];
/** Drawn top to bottom in this order. */
const DRAW_ORDER: YearCardSection[] = ['best', 'progress', 'months', 'calendar', 'competitions'];
const SECTION_LABEL_H = 48;

function drawStat(ctx: CanvasRenderingContext2D, stat: YearCardStat, x: number, top: number, maxW: number, look: YearCardLook) {
	const family = PB_CARD_FONT_FAMILY[look.font];
	const bold = PB_CARD_FONT_WEIGHT[look.font];
	let valueX = x;
	if (stat.color) {
		ctx.fillStyle = stat.color;
		ctx.beginPath();
		ctx.arc(x + 15, top + 36, 15, 0, Math.PI * 2);
		ctx.fill();
		valueX = x + 44;
	}
	ctx.fillStyle = look.textColor;
	fitFont(ctx, stat.value, bold, family, 68, maxW - (valueX - x), 36);
	ctx.fillText(stat.value, valueX, top + 56);
	ctx.fillStyle = hexToRgba(look.textColor, 0.72);
	ctx.font = `600 22px ${MONO}`;
	setSpacing(ctx, 0.12, 22);
	fitFont(ctx, stat.label, 600, MONO, 22, maxW, 16);
	ctx.fillText(stat.label, x, top + 92);
	setSpacing(ctx, 0, 0);
}

/** A hairline and a small label over a section. */
function drawSectionLabel(ctx: CanvasRenderingContext2D, label: string, y: number, look: YearCardLook) {
	ctx.fillStyle = hexToRgba(look.textColor, 0.14);
	ctx.fillRect(PAD_X, y, CONTENT_W, 2);
	ctx.fillStyle = hexToRgba(look.textColor, 0.72);
	ctx.font = `600 22px ${MONO}`;
	setSpacing(ctx, 0.12, 22);
	fitFont(ctx, label, 600, MONO, 22, CONTENT_W, 16);
	ctx.fillText(label, PAD_X, y + 38);
	setSpacing(ctx, 0, 0);
}

function drawBest(ctx: CanvasRenderingContext2D, best: YearCardBest, y: number, look: YearCardLook) {
	const family = PB_CARD_FONT_FAMILY[look.font];
	const bold = PB_CARD_FONT_WEIGHT[look.font];
	drawSectionLabel(ctx, best.label, y, look);
	const top = y + SECTION_LABEL_H;
	const boxH = SECTION_H.best - BEST_SCRAMBLE_H - SECTION_LABEL_H - 8;
	let imageW = 0;
	if (best.image) {
		const iw = (best.image as HTMLCanvasElement).width || 1;
		const ih = (best.image as HTMLCanvasElement).height || 1;
		const scale = Math.min((CONTENT_W * 0.45) / iw, boxH / ih);
		imageW = iw * scale;
		ctx.drawImage(best.image, PAD_X + CONTENT_W - imageW, top + (boxH - ih * scale) / 2, imageW, ih * scale);
	}
	const textW = CONTENT_W - imageW - (imageW ? 40 : 0);
	ctx.fillStyle = look.textColor;
	const size = fitFont(ctx, best.time, bold, family, 120, textW, 60);
	ctx.fillText(best.time, PAD_X, top + 20 + size * 0.74);
	ctx.fillStyle = hexToRgba(look.textColor, 0.72);
	ctx.font = `600 26px ${MONO}`;
	fitFont(ctx, best.day, 600, MONO, 26, textW, 18);
	ctx.fillText(best.day, PAD_X, top + 20 + size * 0.74 + 52);

	if (best.scramble) {
		ctx.fillStyle = hexToRgba(look.textColor, 0.86);
		ctx.font = `500 ${BEST_SCRAMBLE_SIZE}px ${MONO}`;
		const lines = wrapWords(ctx, best.scramble, CONTENT_W, BEST_SCRAMBLE_LINES);
		lines.forEach((line, i) => ctx.fillText(line, PAD_X, top + boxH + 16 + BEST_SCRAMBLE_SIZE + i * BEST_SCRAMBLE_LINE));
	}
}

/** Words into at most `max` lines of `width`; the last line ends in an ellipsis when text is left. */
function wrapWords(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
	const lines: string[] = [];
	let line = '';
	const words = text.split(/\s+/).filter(Boolean);
	for (let i = 0; i < words.length; i++) {
		const next = line ? `${line} ${words[i]}` : words[i];
		if (ctx.measureText(next).width <= width || !line) {
			line = next;
			continue;
		}
		if (lines.length === max - 1) {
			let cut = line;
			while (cut && ctx.measureText(`${cut} …`).width > width) cut = cut.slice(0, cut.lastIndexOf(' '));
			lines.push(`${cut} …`);
			return lines;
		}
		lines.push(line);
		line = words[i];
	}
	if (line) lines.push(line);
	return lines;
}

function drawProgress(ctx: CanvasRenderingContext2D, progress: YearCardProgress, y: number, look: YearCardLook) {
	drawSectionLabel(ctx, progress.label, y, look);
	const top = y + SECTION_LABEL_H + 10;
	const h = SECTION_H.progress - SECTION_LABEL_H - 60;
	const values = [...progress.means, ...progress.bests].filter((v): v is number => v != null);
	const min = Math.min(...values);
	const max = Math.max(...values);
	const span = max - min || 1;
	const x = (i: number) => PAD_X + 12 + (i * (CONTENT_W - 24)) / 11;
	const yOf = (v: number) => top + ((max - v) / span) * h;
	const line = (list: (number | null)[], color: string, width: number) => {
		const points = list.map((v, i) => (v == null ? null : [x(i), yOf(v)])).filter((p): p is number[] => !!p);
		if (points.length < 2) return;
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.lineJoin = 'round';
		ctx.lineCap = 'round';
		ctx.beginPath();
		// A month without solves breaks the line instead of bridging it.
		list.forEach((v, i) => {
			if (v == null) return;
			if (i > 0 && list[i - 1] != null) ctx.lineTo(x(i), yOf(v));
			else {
				ctx.moveTo(x(i), yOf(v));
				ctx.lineTo(x(i), yOf(v));
			}
		});
		ctx.stroke();
		ctx.fillStyle = color;
		for (const [px, py] of [points[0], points[points.length - 1]]) {
			ctx.beginPath();
			ctx.arc(px, py, width * 1.3, 0, Math.PI * 2);
			ctx.fill();
		}
	};
	line(progress.bests, hexToRgba(look.accentColor, 0.45), 4);
	line(progress.means, look.accentColor, 7);
	ctx.fillStyle = hexToRgba(look.textColor, 0.72);
	ctx.font = `600 22px ${MONO}`;
	ctx.textAlign = 'center';
	progress.monthLabels.forEach((l, i) => ctx.fillText(l, x(i), top + h + 44));
	ctx.textAlign = 'left';
}

function drawMonths(ctx: CanvasRenderingContext2D, months: number[], labels: string[], y: number, look: YearCardLook) {
	// Twelve bars over the width, the busiest month in the full accent, its letter under each.
	const accent = look.accentColor;
	const gap = 14;
	const barW = (CONTENT_W - gap * 11) / 12;
	const barMax = SECTION_H.months - 48;
	const max = Math.max(...months);
	months.forEach((n, i) => {
		const h = max > 0 ? Math.max(n > 0 ? 6 : 2, (barMax * n) / max) : 2;
		const x = PAD_X + i * (barW + gap);
		ctx.fillStyle = n === max ? accent : hexToRgba(accent, n > 0 ? 0.45 : 0.18);
		ctx.fillRect(x, y + barMax - h, barW, h);
		ctx.fillStyle = hexToRgba(look.textColor, 0.72);
		ctx.font = `600 22px ${MONO}`;
		ctx.textAlign = 'center';
		ctx.fillText(labels[i] || '', x + barW / 2, y + barMax + 38);
		ctx.textAlign = 'left';
	});
}

const CAL_ALPHA = [0.1, 0.32, 0.52, 0.76, 1];

function drawCalendar(ctx: CanvasRenderingContext2D, calendar: YearCardCalendar, labels: string[], y: number, look: YearCardLook) {
	drawSectionLabel(ctx, calendar.label, y, look);
	const top = y + SECTION_LABEL_H + 6;
	const labelW = 34;
	const gap = 4;
	const cell = (CONTENT_W - labelW - gap * 30) / 31;
	const rowH = (SECTION_H.calendar - SECTION_LABEL_H - 10) / 12;
	const size = Math.min(cell, rowH - gap);
	let offset = 0;
	for (let m = 0; m < 12; m++) {
		const days = new Date(Date.UTC(calendar.year, m + 1, 0)).getUTCDate();
		const rowY = top + m * rowH;
		ctx.fillStyle = hexToRgba(look.textColor, 0.72);
		ctx.font = `600 18px ${MONO}`;
		ctx.fillText(labels[m] || '', PAD_X, rowY + size * 0.8);
		for (let d = 0; d < days; d++) {
			const level = calendar.levels[offset + d] || 0;
			ctx.fillStyle = hexToRgba(look.accentColor, CAL_ALPHA[level]);
			ctx.fillRect(PAD_X + labelW + d * (cell + gap), rowY, cell, size);
		}
		offset += days;
	}
}

/** Draws the picture; returns the sections asked for that did not fit. */
export function drawYearCard(ctx: CanvasRenderingContext2D, data: YearCardData, look: YearCardLook): YearCardResult {
	const H = PB_CARD_HEIGHT;
	const family = PB_CARD_FONT_FAMILY[look.font];
	const bold = PB_CARD_FONT_WEIGHT[look.font];
	const text = look.textColor;
	const muted = hexToRgba(text, 0.72);
	const accent = look.accentColor;

	ctx.save();
	ctx.clearRect(0, 0, PB_CARD_WIDTH, H);
	ctx.textBaseline = 'alphabetic';
	ctx.textAlign = 'left';
	drawCardGround(ctx, look);

	// Top: the year, and the year's word under it
	const TITLE = 46;
	const SUBTITLE = 76;
	ctx.fillStyle = accent;
	ctx.fillRect(PAD_X, PAD_TOP + 10, 24, 24);
	setSpacing(ctx, 0.12, TITLE);
	fitFont(ctx, data.title, bold, family, TITLE, CONTENT_W - 44, 28);
	ctx.fillText(data.title, PAD_X + 44, PAD_TOP + 42);
	setSpacing(ctx, 0, 0);
	let topEnd = PAD_TOP + 42 + 40;
	if (data.subtitle) {
		ctx.fillStyle = muted;
		fitFont(ctx, data.subtitle, bold, family, SUBTITLE, CONTENT_W, 36);
		ctx.fillText(data.subtitle, PAD_X, PAD_TOP + 42 + 24 + SUBTITLE);
		topEnd = PAD_TOP + 42 + 24 + SUBTITLE + 60;
	}

	const footerTop = H - PAD_BOTTOM - CARD_FOOTER_H;
	const room = footerTop - 56 - topEnd;

	// Middle: the count, its label, the accent rule, the grid, then the sections that fit
	const totalSize = fitFont(ctx, data.total, bold, family, 260, CONTENT_W, 120);
	const totalH = totalSize * 0.74;
	const headH = totalH + 24 + 30 + RULE_GAP + 8 + RULE_GAP;
	const statRows = Math.ceil(Math.min(6, data.stats.length) / 2);
	const statsH = statRows * STAT_ROW_H;
	const wanted = new Set<YearCardSection>();
	if (data.best) wanted.add('best');
	if (data.progress) wanted.add('progress');
	if (data.months && data.months.some((n) => n > 0)) wanted.add('months');
	if (data.calendar) wanted.add('calendar');
	if (data.competitions?.length) wanted.add('competitions');
	const shown = new Set(wanted);
	const middleH = () => headH + statsH + [...shown].reduce((a, s) => a + GAP + SECTION_H[s], 0);
	const dropped: YearCardSection[] = [];
	for (const section of DROP_ORDER) {
		if (middleH() <= room) break;
		if (shown.delete(section)) dropped.push(section);
	}
	let y = topEnd + Math.max(0, (room - middleH()) / 2);

	ctx.fillStyle = text;
	ctx.font = `${bold} ${totalSize}px ${family}`;
	setSpacing(ctx, -0.03, totalSize);
	ctx.fillText(data.total, PAD_X - totalSize * 0.02, y + totalH);
	setSpacing(ctx, 0, 0);
	y += totalH + 24;
	ctx.fillStyle = muted;
	ctx.font = `600 30px ${MONO}`;
	setSpacing(ctx, 0.14, 30);
	ctx.fillText(data.totalLabel, PAD_X, y + 26);
	setSpacing(ctx, 0, 0);
	y += 30 + RULE_GAP;
	ctx.fillStyle = accent;
	ctx.fillRect(PAD_X, y, 180, 8);
	y += 8 + RULE_GAP;

	const colW = CONTENT_W / 2;
	data.stats.slice(0, 6).forEach((stat, i) => {
		drawStat(ctx, stat, PAD_X + (i % 2) * colW, y + Math.floor(i / 2) * STAT_ROW_H, colW - 24, look);
	});
	y += statsH;

	for (const section of DRAW_ORDER) {
		if (!shown.has(section)) continue;
		y += GAP;
		if (section === 'best') drawBest(ctx, data.best, y, look);
		else if (section === 'progress') drawProgress(ctx, data.progress, y, look);
		else if (section === 'months') drawMonths(ctx, data.months, data.monthLabels, y, look);
		else if (section === 'calendar') drawCalendar(ctx, data.calendar, data.monthLabels, y, look);
		else {
			drawSectionLabel(ctx, data.competitionsLabel, y, look);
			const comps = data.competitions.slice(0, 5);
			const w = CONTENT_W / comps.length;
			comps.forEach((stat, i) => drawStat(ctx, stat, PAD_X + i * w, y + 56, w - 24, look));
		}
		y += SECTION_H[section];
	}

	drawCardFooter(ctx, look, data.username, data.date, footerTop);
	ctx.restore();
	return { dropped, spare: Math.max(0, room - middleH()) };
}
