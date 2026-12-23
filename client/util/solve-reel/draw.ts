import {hexToRgba, PB_CARD_FONT_FAMILY, PB_CARD_FONT_WEIGHT, PbCardBackground, PbCardFont} from '../../lib/pb_share/card_style';
import {
	CARD_FOOTER_H,
	CONTENT_W,
	PAD_BOTTOM,
	PAD_X,
	drawCardFooter,
	drawCardGround,
	drawCover,
	fitFont,
	setSpacing,
} from '../../lib/pb_share/render_card';
import type {ReelFrame} from './timeline';
import type {ReelCube} from './cube3d';
import {outroPose} from './outro';

/**
 * The solve video is the PB share card with the video in it (owner, 2026-12-21): the card's
 * ground, colours, face and footer, the numbers in a band on top and the 3D cube in the top
 * right corner, the footage in a box below. Nothing is written over the footage, so the
 * numbers read whatever the light in the room.
 */

export const REEL_W = 1080;
export const REEL_H = 1920;

const MONO = PB_CARD_FONT_FAMILY.mono;
const FOOTER_TOP = REEL_H - PAD_BOTTOM - CARD_FOOTER_H;
const VIDEO_TOP = 640;
const VIDEO_H = FOOTER_TOP - 40 - VIDEO_TOP;
const VIDEO_RADIUS = 36;
const CUBE_SIDE = 300;
const CUBE_X = REEL_W - PAD_X - CUBE_SIDE + 24;
const CUBE_Y = 70;
const LABEL_Y = 150;
const TIME_Y = 330;
const TIME_SIZE = 170;
const TIME_MAX_W = CUBE_X - PAD_X - 24;
const CELLS_Y = 410;
/** The share card fades in over the last frame of the footage. */
const END_FADE_SEC = 0.35;
const ROW_H = 52;
const ROW_SIZE = 34;
const COL_W = (CONTENT_W - 64) / 2;

export interface ReelLook {
	font: PbCardFont;
	background: PbCardBackground;
	backgroundImage: CanvasImageSource | null;
	bgColor: string;
	textColor: string;
	accentColor: string;
	avatar: CanvasImageSource | null;
	logo: CanvasImageSource | null;
	pro: boolean;
	cubeLabel: string;
	username: string;
	date: string;
	formatTime: (ms: number) => string;
	/** Phase times, cut to two decimals as on the share card. */
	formatPhase: (ms: number) => string;
	/** One label per phase, in timeline order. */
	phaseLabels: string[];
	/** Per phase: skipped (an OLL or PLL skip), shown with the card's word for it. */
	phaseSkipped: boolean[];
	skipLabel: string;
	/** The 3D cube; null without WebGL. */
	cube: ReelCube | null;
}

interface Cell {
	label: string;
	value: string;
	/** The running phase: drawn in the accent with a dot. */
	current?: boolean;
	/** Not reached yet. */
	pending?: boolean;
}

// The ground and the footer never change within a video: drawn once, copied each frame.
const backdrops = new WeakMap<ReelLook, HTMLCanvasElement>();

function backdrop(look: ReelLook): HTMLCanvasElement {
	let canvas = backdrops.get(look);
	if (canvas) return canvas;
	canvas = document.createElement('canvas');
	canvas.width = REEL_W;
	canvas.height = REEL_H;
	const g = canvas.getContext('2d')!;
	drawCardGround(g, look);
	drawCardFooter(g, {...look, showName: true, showDate: true}, look.username, look.date, FOOTER_TOP);
	if (look.pro) drawProTag(g, look);
	backdrops.set(look, canvas);
	return canvas;
}

/** "PRO" over the footer's brand: a Pro video is signed ZKT TIMER PRO. */
function drawProTag(g: CanvasRenderingContext2D, look: ReelLook) {
	const family = PB_CARD_FONT_FAMILY[look.font];
	g.save();
	g.font = `${PB_CARD_FONT_WEIGHT[look.font]} 26px ${family}`;
	setSpacing(g, 0.16, 26);
	g.textAlign = 'right';
	g.fillStyle = look.accentColor;
	g.fillText('PRO', REEL_W - PAD_X, FOOTER_TOP + 34);
	g.restore();
}

function drawVideo(g: CanvasRenderingContext2D, video: CanvasImageSource, look: ReelLook) {
	g.save();
	g.beginPath();
	g.roundRect(PAD_X, VIDEO_TOP, CONTENT_W, VIDEO_H, VIDEO_RADIUS);
	g.clip();
	g.fillStyle = '#000';
	g.fillRect(PAD_X, VIDEO_TOP, CONTENT_W, VIDEO_H);
	drawCover(g, video, PAD_X, VIDEO_TOP, CONTENT_W, VIDEO_H);
	g.restore();
	g.strokeStyle = hexToRgba(look.textColor, 0.12);
	g.lineWidth = 2;
	g.beginPath();
	g.roundRect(PAD_X, VIDEO_TOP, CONTENT_W, VIDEO_H, VIDEO_RADIUS);
	g.stroke();
}

function drawLabelRow(g: CanvasRenderingContext2D, look: ReelLook) {
	g.textAlign = 'left';
	g.font = `600 32px ${PB_CARD_FONT_FAMILY[look.font]}`;
	setSpacing(g, 0.12, 32);
	g.fillStyle = hexToRgba(look.textColor, 0.62);
	g.fillText(look.cubeLabel, PAD_X, LABEL_Y);
	setSpacing(g, 0, 0);
}

function drawTime(g: CanvasRenderingContext2D, look: ReelLook, ms: number) {
	const text = look.formatTime(ms);
	g.textAlign = 'left';
	g.fillStyle = look.textColor;
	fitFont(g, text, 500, MONO, TIME_SIZE, TIME_MAX_W, 96);
	setSpacing(g, -0.02, TIME_SIZE);
	g.fillText(text, PAD_X - 6, TIME_Y);
	setSpacing(g, 0, 0);
}

/** Two columns, filled top to bottom: Cross and the F2L pairs on the left, the rest on the right. */
function drawCells(g: CanvasRenderingContext2D, look: ReelLook, cells: Cell[], top: number) {
	const family = PB_CARD_FONT_FAMILY[look.font];
	const rows = Math.ceil(cells.length / 2);
	cells.forEach((c, i) => {
		const col = Math.floor(i / rows);
		const left = PAD_X + col * (COL_W + 64);
		const right = left + COL_W;
		const y = top + (i % rows) * ROW_H;
		const color = c.current ? look.accentColor : c.pending ? hexToRgba(look.textColor, 0.36) : look.textColor;
		g.fillStyle = color;
		g.textAlign = 'left';
		let x = left;
		if (c.current) {
			g.beginPath();
			g.arc(x + 8, y - 11, 8, 0, Math.PI * 2);
			g.fill();
			x += 30;
		}
		g.font = `${c.current ? 800 : 600} ${ROW_SIZE}px ${family}`;
		g.fillText(c.label, x, y, right - x - (c.value ? 130 : 0));
		if (!c.value) return;
		g.textAlign = 'right';
		g.font = `${c.current ? 700 : 400} ${ROW_SIZE}px ${MONO}`;
		g.fillStyle = c.current ? look.accentColor : c.pending ? hexToRgba(look.textColor, 0.36) : hexToRgba(look.textColor, 0.8);
		g.fillText(c.value, right, y);
	});
}

function phaseCells(look: ReelLook, f: ReelFrame): Cell[] {
	return look.phaseLabels.map((label, i) => {
		const ms = f.phaseMs[i];
		return {label, value: ms === null ? '--' : look.phaseSkipped[i] ? look.skipLabel : look.formatPhase(ms), current: i === f.phaseIndex, pending: ms === null};
	});
}

/** One frame of the solve; past its end the clock and the phases hold their final values. */
export function drawSolveFrame(g: CanvasRenderingContext2D, video: CanvasImageSource, f: ReelFrame, look: ReelLook) {
	g.drawImage(backdrop(look), 0, 0);
	drawVideo(g, video, look);
	drawLabelRow(g, look);
	drawTime(g, look, f.elapsedMs);
	if (look.pro && look.phaseLabels.length) {
		drawCells(g, look, [...phaseCells(look, f), {label: 'TPS', value: f.tps.toFixed(1)}], CELLS_Y);
	}
	look.cube?.draw(g, CUBE_X, CUBE_Y, CUBE_SIDE, f.facelets, f.atMs);
}

/**
 * The closing seconds: the share card (owner, 2026-12-21: the numbers large once the solve is
 * over), fading in over the solve's last frame. `card` is drawn once by the caller.
 */
export function drawEndFrame(g: CanvasRenderingContext2D, card: CanvasImageSource, video: CanvasImageSource, last: ReelFrame, look: ReelLook, sec: number) {
	const k = Math.min(1, sec / END_FADE_SEC);
	if (k < 1) drawSolveFrame(g, video, last, look);
	g.globalAlpha = k;
	g.drawImage(card, 0, 0);
	g.globalAlpha = 1;
}

// The closing scene is the brand's, the same in every video whatever the user's card looks like:
// the app's own dark ground, white name, Pro in its champagne gold.
const BRAND_GROUND = '#12141c';
const BRAND_TEXT = '#ffffff';
const PRO_GOLD = '#e8c98c';
const BRAND_NAME = 'ZKT TIMER';
const BRAND_FAMILY = PB_CARD_FONT_FAMILY.archivo;
const BRAND_WEIGHT = PB_CARD_FONT_WEIGHT.archivo;
const OUTRO_NAME_Y = 1270;
const OUTRO_NAME_SIZE = 88;

/**
 * The closing scene, `sec` into it: the logo clip's frame (`clip`, drawn on the brand ground; the
 * plain ground when it cannot be read) fading in over the share card, the name under it.
 */
export function drawOutroFrame(g: CanvasRenderingContext2D, card: CanvasImageSource, look: ReelLook, sec: number, clip: CanvasImageSource | null) {
	const pose = outroPose(sec);
	if (pose.ground < 1) g.drawImage(card, 0, 0);
	g.globalAlpha = pose.ground;
	if (clip) {
		g.drawImage(clip, 0, 0, REEL_W, REEL_H);
	} else {
		g.fillStyle = BRAND_GROUND;
		g.fillRect(0, 0, REEL_W, REEL_H);
	}

	// The name comes in with the logo, under the same fade.
	g.save();
	g.font = `${BRAND_WEIGHT} ${OUTRO_NAME_SIZE}px ${BRAND_FAMILY}`;
	setSpacing(g, 0.08, OUTRO_NAME_SIZE);
	const nameW = g.measureText(BRAND_NAME).width;
	const gap = OUTRO_NAME_SIZE * 0.32;
	const proW = look.pro ? g.measureText('PRO').width : 0;
	let x = (REEL_W - nameW - (look.pro ? gap + proW : 0)) / 2;
	const y = OUTRO_NAME_Y;
	g.textAlign = 'left';
	g.fillStyle = BRAND_TEXT;
	g.fillText(BRAND_NAME, x, y);
	if (look.pro) {
		x += nameW + gap;
		g.fillStyle = PRO_GOLD;
		g.fillText('PRO', x, y);
	}
	g.restore();
	g.globalAlpha = 1;
}
