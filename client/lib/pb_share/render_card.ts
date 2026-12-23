import {
	AveragePart,
	hexToRgba,
	PB_CARD_FONT_FAMILY,
	PB_CARD_FONT_WEIGHT,
	PbCardBackground,
	PbCardFont,
} from './card_style';

/**
 * Draws the PB share card: a 1080x1920 picture, the size of an Instagram story. Drawn straight
 * with the 2D canvas API rather than snapshotting DOM (the Cuber Card's html2canvas): one
 * function paints the live preview and the shared file alike, with the fonts and colours the
 * user picked, and there is no hidden DOM to keep in step.
 */

export const PB_CARD_WIDTH = 1080;
export const PB_CARD_HEIGHT = 1920;

export const PAD_X = 96;
export const PAD_TOP = 140;
export const PAD_BOTTOM = 120;
export const CONTENT_W = PB_CARD_WIDTH - PAD_X * 2;
const MONO = PB_CARD_FONT_FAMILY.mono;
/** The scramble picture's largest box; it shrinks to the room left, and below the least it goes. */
const PICTURE_MAX_W = 600;
const PICTURE_MAX_H = 420;
const PICTURE_MIN_H = 200;
const PICTURE_GAP = 36;
const BRAND = 'ZKT TIMER';
const LOGO_SIZE = 64;

export interface PbCardData {
	kind: 'single' | 'average';
	time: string;
	/** "3x3", "Pyraminx", a custom type's name. */
	puzzle: string;
	/** Singles only. */
	scramble?: string;
	/** Averages only: the times (with their scrambles), oldest first. */
	parts?: AveragePart[];
	username?: string;
	date: string;
	/** Numbers under the time (moves, TPS, how many were smart); labels in capitals. Omitted: none. */
	stats?: { value: string; label: string }[];
	/**
	 * Phase breakdown in solve order; weight is the phase's time, for its share of the bar.
	 * details: small lines under its time (its moves, the case it was), when asked for.
	 */
	phases?: { label: string; value: string; weight: number; details?: string[] }[];
	/**
	 * title: the accent line on top ("NEW PB", or the puzzle for any other result); subtitle: the
	 * line under it. The caller sets the capitals it wants, in the user's locale.
	 */
	labels: {
		title: string;
		subtitle: string;
		scramble: string;
		solves: string;
	};
}

export interface PbCardLook {
	font: PbCardFont;
	bgColor: string;
	textColor: string;
	accentColor: string;
	/** The single's scramble, or each solve's under an average. */
	showScramble: boolean;
	showName: boolean;
	showDate: boolean;
	background: PbCardBackground;
	/** The scene, photo or video frame; null draws the plain colour. */
	backgroundImage: CanvasImageSource | null;
	avatar: CanvasImageSource | null;
	/** A single's scramble as a picture (2D net or 3D cube); null: none. */
	scrambleImage: CanvasImageSource | null;
	/** The ZKT logo beside the name in the corner; null draws the name alone. */
	logo: CanvasImageSource | null;
}

function sourceSize(source: CanvasImageSource): [number, number] {
	const s = source as any;
	// displayWidth: a decoded VideoFrame (the solve video's footage).
	const w = s.naturalWidth || s.videoWidth || s.displayWidth || s.width || 0;
	const h = s.naturalHeight || s.videoHeight || s.displayHeight || s.height || 0;
	return [w, h];
}

/** Fills the box with the picture, cropping what does not fit (CSS object-fit: cover). */
export function drawCover(ctx: CanvasRenderingContext2D, source: CanvasImageSource, x: number, y: number, w: number, h: number) {
	const [sw, sh] = sourceSize(source);
	if (!sw || !sh) return;
	const scale = Math.max(w / sw, h / sh);
	const cw = w / scale;
	const ch = h / scale;
	ctx.drawImage(source, (sw - cw) / 2, (sh - ch) / 2, cw, ch, x, y, w, h);
}

export function setSpacing(ctx: CanvasRenderingContext2D, em: number, size: number) {
	// Older WebViews have no letterSpacing; the text is simply set tight there.
	if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${em * size}px`;
}

/** Splits text into lines no wider than maxWidth, breaking at spaces. */
export function wrapWords(measure: (text: string) => number, text: string, maxWidth: number): string[] {
	const words = text.split(/\s+/).filter(Boolean);
	const lines: string[] = [];
	let line = '';
	for (const word of words) {
		const next = line ? `${line} ${word}` : word;
		if (line && measure(next) > maxWidth) {
			lines.push(line);
			line = word;
		} else {
			line = next;
		}
	}
	if (line) lines.push(line);
	return lines;
}

export function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, family: string, start: number, maxWidth: number, min: number): number {
	let size = start;
	ctx.font = `${weight} ${size}px ${family}`;
	while (size > min && ctx.measureText(text).width > maxWidth) {
		size -= 4;
		ctx.font = `${weight} ${size}px ${family}`;
	}
	return size;
}

/** The card's ground: its colour, the scene or photo over it, and a veil under a photo. */
export function drawCardGround(ctx: CanvasRenderingContext2D, look: Pick<PbCardLook, 'bgColor' | 'background' | 'backgroundImage'>) {
	const W = PB_CARD_WIDTH;
	const H = PB_CARD_HEIGHT;
	ctx.fillStyle = look.bgColor;
	ctx.fillRect(0, 0, W, H);
	if (look.background !== 'theme' && look.backgroundImage) {
		drawCover(ctx, look.backgroundImage, 0, 0, W, H);
		if (look.background === 'photo') {
			// A photo can be bright anywhere: a dark veil keeps the words readable on any picture.
			const veil = ctx.createLinearGradient(0, 0, 0, H);
			veil.addColorStop(0, 'rgba(0,0,0,0.62)');
			veil.addColorStop(0.3, 'rgba(0,0,0,0.38)');
			veil.addColorStop(0.6, 'rgba(0,0,0,0.45)');
			veil.addColorStop(1, 'rgba(0,0,0,0.75)');
			ctx.fillStyle = veil;
			ctx.fillRect(0, 0, W, H);
		}
	}
}

/** Height of the footer block from its rule to the card's bottom padding. */
export const CARD_FOOTER_H = 128;

/**
 * The card's bottom row from `footerTop` down: a hairline, the avatar and @name with the date
 * under it, and the ZKT logo with its name in the corner, in the card's own face.
 */
export function drawCardFooter(
	ctx: CanvasRenderingContext2D,
	look: Pick<PbCardLook, 'font' | 'textColor' | 'accentColor' | 'showName' | 'showDate' | 'avatar' | 'logo'>,
	username: string | undefined,
	date: string,
	footerTop: number
) {
	const family = PB_CARD_FONT_FAMILY[look.font];
	const bold = PB_CARD_FONT_WEIGHT[look.font];
	const text = look.textColor;
	const muted = hexToRgba(text, 0.72);
	const accent = look.accentColor;
	ctx.save();
	ctx.textAlign = 'left';
	ctx.fillStyle = hexToRgba(text, 0.14);
	ctx.fillRect(PAD_X, footerTop, CONTENT_W, 2);
	const rowMid = footerTop + 40 + 44;
	let x = PAD_X;

	if (look.showName && username) {
		ctx.save();
		ctx.beginPath();
		ctx.arc(x + 44, rowMid, 44, 0, Math.PI * 2);
		ctx.closePath();
		ctx.clip();
		if (look.avatar) {
			drawCover(ctx, look.avatar, x, rowMid - 44, 88, 88);
		} else {
			ctx.fillStyle = accent;
			ctx.fillRect(x, rowMid - 44, 88, 88);
			ctx.fillStyle = '#ffffff';
			ctx.font = `${bold} 42px ${family}`;
			ctx.textAlign = 'center';
			ctx.fillText(username.charAt(0).toUpperCase(), x + 44, rowMid + 15);
		}
		ctx.restore();
		x += 88 + 24;
	}

	// The corner: the logo and the name (owner, 2026-12-09), in the card's own face.
	const brandFont = `${bold} 34px ${family}`;
	ctx.font = brandFont;
	setSpacing(ctx, 0.08, 34);
	const brandTextW = ctx.measureText(BRAND).width;
	setSpacing(ctx, 0, 0);
	const brandW = brandTextW + (look.logo ? LOGO_SIZE + 16 : 0);
	const nameMaxW = PB_CARD_WIDTH - PAD_X - brandW - 32 - x;

	const showName = look.showName && !!username;
	if (showName && look.showDate) {
		ctx.fillStyle = text;
		fitFont(ctx, `@${username}`, bold, family, 38, nameMaxW, 22);
		ctx.fillText(`@${username}`, x, rowMid - 4);
		ctx.fillStyle = muted;
		ctx.font = `500 28px ${family}`;
		ctx.fillText(date, x, rowMid + 34);
	} else if (showName) {
		ctx.fillStyle = text;
		fitFont(ctx, `@${username}`, bold, family, 38, nameMaxW, 22);
		ctx.fillText(`@${username}`, x, rowMid + 13);
	} else if (look.showDate) {
		ctx.fillStyle = muted;
		ctx.font = `500 30px ${family}`;
		ctx.fillText(date, x, rowMid + 11);
	}

	ctx.fillStyle = hexToRgba(text, 0.92);
	ctx.font = brandFont;
	setSpacing(ctx, 0.08, 34);
	ctx.textAlign = 'right';
	ctx.fillText(BRAND, PB_CARD_WIDTH - PAD_X, rowMid + 12);
	setSpacing(ctx, 0, 0);
	if (look.logo) {
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(look.logo, PB_CARD_WIDTH - PAD_X - brandW, rowMid - LOGO_SIZE / 2, LOGO_SIZE, LOGO_SIZE);
	}

	ctx.restore();
}

export function drawPbCard(ctx: CanvasRenderingContext2D, data: PbCardData, look: PbCardLook) {
	const W = PB_CARD_WIDTH;
	const H = PB_CARD_HEIGHT;
	const family = PB_CARD_FONT_FAMILY[look.font];
	const bold = PB_CARD_FONT_WEIGHT[look.font];
	const text = look.textColor;
	const muted = hexToRgba(text, 0.72);
	const accent = look.accentColor;

	ctx.save();
	ctx.clearRect(0, 0, W, H);
	ctx.textBaseline = 'alphabetic';
	ctx.textAlign = 'left';

	drawCardGround(ctx, look);

	// Top: "NEW PB" (or the puzzle) and what it is
	ctx.fillStyle = accent;
	// Sizes raised on the owner's look at a real card (2026-12-07): "3x3" and "Ao5" read small.
	const TITLE = 46;
	const SUBTITLE = 76;
	ctx.fillRect(PAD_X, PAD_TOP + 10, 24, 24);
	setSpacing(ctx, 0.12, TITLE);
	fitFont(ctx, data.labels.title, bold, family, TITLE, CONTENT_W - 44, 28);
	ctx.fillText(data.labels.title, PAD_X + 44, PAD_TOP + 42);
	setSpacing(ctx, 0, 0);
	ctx.fillStyle = muted;
	fitFont(ctx, data.labels.subtitle, bold, family, SUBTITLE, CONTENT_W, 36);
	ctx.fillText(data.labels.subtitle, PAD_X, PAD_TOP + 42 + 24 + SUBTITLE);
	// The middle block never starts closer than this under the subtitle (a long list fills down to it).
	const topEnd = PAD_TOP + 42 + 24 + SUBTITLE + 20 + 40;

	// Bottom row geometry, needed to centre the middle block between the two
	const footerTop = H - PAD_BOTTOM - CARD_FOOTER_H;

	// Middle: the time, a short accent rule, then the scramble or the solves
	const timeSize = fitFont(ctx, data.time, bold, family, 300, CONTENT_W, 120);
	const timeH = timeSize * 0.74;
	const ruleGap = 48;
	const LABEL_H = 24;
	const parts = data.kind === 'average' ? data.parts || [] : [];
	const showSingleText = data.kind === 'single' && look.showScramble && !!data.scramble;
	const picture = data.kind === 'single' ? look.scrambleImage : null;
	const showSingle = showSingleText || !!picture;
	const showList = parts.length > 0 && look.showScramble && parts.some((p) => p.scramble);
	const showRows = parts.length > 0 && !showList;

	// The detail (label included) in the room left above the footer. Only the scramble list can
	// run out of room; it then cuts each scramble short and says so.
	const buildDetail = (detailRoom: number) => {
		let detailH = 0;
		let truncated = false;
		let drawDetail: (top: number) => void = () => {};

		if (showSingle) {
			let lines: string[] = [];
			let size = 34;
			if (showSingleText) {
				const scramble = data.scramble.replace(/\s+/g, ' ').trim();
				for (size of [34, 28, 22]) {
					ctx.font = `500 ${size}px ${MONO}`;
					lines = wrapWords((t) => ctx.measureText(t).width, scramble, CONTENT_W);
					if (lines.length <= 7) break;
				}
				if (lines.length > 9) {
					lines = lines.slice(0, 9);
					lines[8] = `${lines[8]} …`;
				}
			}
			const textEnd = LABEL_H + 14 + lines.length * size * 1.5;
			// The picture under the text, as large as its box and the room allow; with too little
			// room the phases give way first (truncated), then the picture.
			let picW = 0;
			let picH = 0;
			const picGap = lines.length ? PICTURE_GAP : 10;
			if (picture) {
				const [pw, ph] = sourceSize(picture);
				if (pw && ph) {
					picH = Math.min(PICTURE_MAX_H, (PICTURE_MAX_W * ph) / pw, detailRoom - textEnd - picGap);
					if (picH < PICTURE_MIN_H) {
						truncated = true;
						picH = 0;
					}
					picW = (picH * pw) / ph;
				}
			}
			detailH = textEnd + (picH ? picGap + picH : 0);
			drawDetail = (top) => {
				let y = top + LABEL_H + 14;
				ctx.fillStyle = hexToRgba(text, 0.86);
				ctx.font = `500 ${size}px ${MONO}`;
				for (const line of lines) {
					y += size * 1.5;
					ctx.fillText(line, PAD_X, y - size * 0.4);
				}
				if (picH) {
					ctx.imageSmoothingQuality = 'high';
					ctx.drawImage(picture, PAD_X, top + textEnd + picGap, picW, picH);
				}
			};
		} else if (showList) {
			// One row per solve: the time, then its scramble wrapped beside it. The size comes down
			// until the list fits; a long puzzle's scrambles are then cut to as many lines as fit.
			const n = parts.length;
			let size = 32;
			let timeW = 0;
			let wrapped: string[][] = [];
			const layout = (sz: number) => {
				ctx.font = `600 ${sz}px ${family}`;
				timeW = Math.max(...parts.map((p) => ctx.measureText(p.text).width));
				const scrW = CONTENT_W - timeW - sz * 1.1;
				ctx.font = `500 ${Math.round(sz * 0.88)}px ${MONO}`;
				wrapped = parts.map((p) =>
					wrapWords((t) => ctx.measureText(t).width, (p.scramble || '').replace(/\s+/g, ' ').trim(), scrW)
				);
				const lineCount = wrapped.reduce((a, l) => a + Math.max(1, l.length), 0);
				return LABEL_H + 18 + lineCount * sz * 1.45 + (n - 1) * sz * 0.55;
			};
			for (size of [32, 28, 25, 22, 19]) {
				detailH = layout(size);
				if (detailH <= detailRoom) break;
			}
			if (detailH > detailRoom) {
				truncated = true;
				const perRow = Math.max(1, Math.floor((detailRoom - LABEL_H - 18 - (n - 1) * size * 0.55) / (n * size * 1.45)));
				wrapped = wrapped.map((l) => (l.length > perRow ? [...l.slice(0, perRow - 1), `${l[perRow - 1]} …`] : l));
				const lineCount = wrapped.reduce((a, l) => a + Math.max(1, l.length), 0);
				detailH = LABEL_H + 18 + lineCount * size * 1.45 + (n - 1) * size * 0.55;
			}
			const lineH = size * 1.45;
			drawDetail = (top) => {
				let y = top + LABEL_H + 18;
				const scrX = PAD_X + timeW + size * 1.1;
				parts.forEach((part, i) => {
					ctx.fillStyle = part.trimmed ? muted : hexToRgba(text, 0.92);
					ctx.font = `600 ${size}px ${family}`;
					ctx.fillText(part.text, PAD_X, y + size);
					ctx.fillStyle = hexToRgba(text, 0.78);
					ctx.font = `500 ${Math.round(size * 0.88)}px ${MONO}`;
					wrapped[i].forEach((line, j) => ctx.fillText(line, scrX, y + size + j * lineH));
					y += Math.max(1, wrapped[i].length) * lineH + size * 0.55;
				});
			};
		} else if (showRows) {
			// The times on one line (two for an Ao12), even gaps between them; the size comes down
			// until the widest line fits with at least a minimal gap.
			const perLine = parts.length > 6 ? Math.ceil(parts.length / 2) : parts.length;
			const rows: AveragePart[][] = [];
			for (let i = 0; i < parts.length; i += perLine) rows.push(parts.slice(i, i + perLine));
			let size = 44;
			for (; size > 20; size -= 2) {
				ctx.font = `600 ${size}px ${family}`;
				const fits = rows.every(
					(row) => row.reduce((a, p) => a + ctx.measureText(p.text).width, 0) + (row.length - 1) * size * 0.6 <= CONTENT_W
				);
				if (fits) break;
			}
			const lineH = size * 1.5;
			detailH = LABEL_H + 18 + rows.length * lineH;
			drawDetail = (top) => {
				ctx.font = `600 ${size}px ${family}`;
				rows.forEach((row, r) => {
					const widths = row.map((p) => ctx.measureText(p.text).width);
					const total = widths.reduce((a, w) => a + w, 0);
					const gap = row.length > 1 ? Math.min(size * 1.4, (CONTENT_W - total) / (row.length - 1)) : 0;
					let px = PAD_X;
					const baseline = top + LABEL_H + 18 + r * lineH + size * 0.86;
					row.forEach((part, i) => {
						ctx.fillStyle = part.trimmed ? muted : hexToRgba(text, 0.92);
						ctx.fillText(part.text, px, baseline);
						px += widths[i] + gap;
					});
				});
			};
		}
		return { h: detailH, draw: drawDetail, truncated };
	};

	// Moves and TPS, then the phases, between the rule and the detail. When the room is short
	// (an Ao12 with its scrambles), the phases give way before a scramble is cut.
	const BLOCK_GAP = 44;
	const STATS_H = 86;
	const PHASE_DETAIL_H = 34;
	const phaseDetailLines = Math.max(0, ...(data.phases || []).map((p) => p.details?.length || 0));
	const PHASES_H = 104 + phaseDetailLines * PHASE_DETAIL_H;
	const stats = data.stats?.length ? data.stats : null;
	let phases = data.phases && data.phases.length >= 2 ? data.phases : null;
	const baseRoom = footerTop - 56 - topEnd - (timeH + ruleGap + 8 + ruleGap);
	const roomFor = () => baseRoom - (stats ? STATS_H + BLOCK_GAP : 0) - (phases ? PHASES_H + BLOCK_GAP : 0);
	let detail = buildDetail(roomFor());
	if (detail.truncated && phases) {
		phases = null;
		detail = buildDetail(roomFor());
	}
	const blocks = [stats ? STATS_H : 0, phases ? PHASES_H : 0, detail.h].filter((h) => h > 0);
	const contentH = blocks.reduce((a, h) => a + h, 0) + Math.max(0, blocks.length - 1) * BLOCK_GAP;

	const middleH = timeH + ruleGap + 8 + (blocks.length ? ruleGap + contentH : 0);
	let y = topEnd + Math.max(0, (footerTop - 56 - topEnd - middleH) / 2);

	ctx.fillStyle = text;
	ctx.font = `${bold} ${timeSize}px ${family}`;
	setSpacing(ctx, -0.03, timeSize);
	ctx.fillText(data.time, PAD_X - timeSize * 0.02, y + timeH);
	setSpacing(ctx, 0, 0);
	y += timeH + ruleGap;

	ctx.fillStyle = accent;
	ctx.fillRect(PAD_X, y, 180, 8);
	y += 8 + ruleGap;

	if (stats) {
		let x = PAD_X;
		for (const item of stats) {
			ctx.fillStyle = text;
			ctx.font = `${bold} 64px ${family}`;
			const valueW = ctx.measureText(item.value).width;
			ctx.fillText(item.value, x, y + 48);
			ctx.fillStyle = muted;
			ctx.font = `600 22px ${MONO}`;
			setSpacing(ctx, 0.12, 22);
			const labelW = ctx.measureText(item.label).width;
			ctx.fillText(item.label, x, y + 82);
			setSpacing(ctx, 0, 0);
			x += Math.max(valueW, labelW) + 72;
		}
		y += STATS_H + BLOCK_GAP;
	}

	if (phases) {
		// The bar shares the width by time; under it one column per phase, each with a square in
		// its segment's shade, so a sliver of a phase is still read in its column.
		const n = phases.length;
		const gap = 6;
		const total = phases.reduce((a, p) => a + p.weight, 0);
		const barW = CONTENT_W - gap * (n - 1);
		const shade = (i: number) => (i % 2 ? hexToRgba(accent, 0.5) : accent);
		let px = PAD_X;
		phases.forEach((phase, i) => {
			const w = total > 0 ? (barW * phase.weight) / total : barW / n;
			ctx.fillStyle = shade(i);
			if (w > 0) ctx.fillRect(px, y, w, 12);
			px += w + gap;
		});
		const colW = CONTENT_W / n;
		phases.forEach((phase, i) => {
			const cx = PAD_X + i * colW;
			ctx.fillStyle = shade(i);
			ctx.fillRect(cx, y + 40, 12, 12);
			ctx.fillStyle = muted;
			ctx.font = `600 22px ${MONO}`;
			setSpacing(ctx, 0.1, 22);
			ctx.fillText(phase.label, cx + 22, y + 52);
			setSpacing(ctx, 0, 0);
			ctx.fillStyle = hexToRgba(text, 0.92);
			fitFont(ctx, phase.value, 600, family, 38, colW - 16, 22);
			ctx.fillText(phase.value, cx, y + 98);
			(phase.details || []).forEach((line, j) => {
				ctx.fillStyle = muted;
				fitFont(ctx, line, 500, MONO, 24, colW - 16, 16);
				ctx.fillText(line, cx, y + 98 + (j + 1) * PHASE_DETAIL_H);
			});
		});
		y += PHASES_H + BLOCK_GAP;
	}

	if (detail.h) {
		ctx.fillStyle = muted;
		ctx.font = `600 24px ${MONO}`;
		setSpacing(ctx, 0.12, 24);
		ctx.fillText(showSingle ? data.labels.scramble : data.labels.solves, PAD_X, y + 20);
		setSpacing(ctx, 0, 0);
		detail.draw(y);
	}

	// Bottom: who and when, and where it was timed
	drawCardFooter(ctx, look, data.username, data.date, footerTop);

	ctx.restore();
}
