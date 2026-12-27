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
import {layoutMoves, MovesLayout, panelAt, ReelMove} from './moves_panel';
import {isLightRgb} from '../../components/timer/timer_background/presets/theme_colors';
import {outroPose} from './outro';

/**
 * The solve video is the PB share card with the video in it (owner, 2026-12-21): the card's
 * ground, colours, face and footer, the numbers in a band on top and the 3D cube in the top
 * right corner, the footage in a box below. Nothing is written over the footage, so the
 * numbers read whatever the light in the room.
 *
 * Without footage (the cube video, product decision) the box holds the 3D cube large instead
 * of the corner, and under it the running step's moves (Pro).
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
/** The time where the band has nothing else: no phases under it, no cube beside it. */
const TIME_ALONE = {y: 510, size: 280, maxW: CONTENT_W};
const BOX_PAD = 40;
/** The cube video's moves: the foot of the box, the step's name over up to three lines. */
const MOVES_H = 324;
const MOVE_SIZES = [54, 48, 42, 36];
const MOVE_ROWS = 3;
const MOVE_GAP_EM = 0.62;
const MOVE_LINE_EM = 1.34;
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
	/** Per phase: the case it was ("T-Perm"), written beside its name over the moves; null without one. */
	phaseCases?: (string | null)[];
	skipLabel: string;
	/** The 3D cube; null without WebGL. */
	cube: ReelCube | null;
	/** The cube video's moves per phase, in timeline order; null leaves the box to the cube. */
	moves?: ReelMove[][] | null;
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

const layouts = new WeakMap<ReelMove[][], MovesLayout>();
const moveFont = (size: number, weight = 500) => `${weight} ${size}px ${MONO}`;

function movesLayout(g: CanvasRenderingContext2D, phases: ReelMove[][]): MovesLayout {
	let layout = layouts.get(phases);
	if (!layout) {
		const width = (text: string, size: number) => {
			g.font = moveFont(size);
			return g.measureText(text).width;
		};
		layout = layoutMoves(phases, width, CONTENT_W - BOX_PAD * 2, MOVE_ROWS, MOVE_SIZES, MOVE_GAP_EM);
		layouts.set(phases, layout);
	}
	return layout;
}

function inkOn(hex: string): string {
	const n = parseInt(hex.slice(1), 16);
	return isLightRgb([(n >> 16) & 255, (n >> 8) & 255, n & 255]) ? '#111111' : '#ffffff';
}

/** The running step's name and its moves, the one being made on a filled chip, the rest to come faint. */
function drawMoves(g: CanvasRenderingContext2D, look: ReelLook, phases: ReelMove[][], ms: number) {
	const top = VIDEO_TOP + VIDEO_H - MOVES_H;
	g.fillStyle = hexToRgba(look.textColor, 0.12);
	g.fillRect(PAD_X + BOX_PAD, top, CONTENT_W - BOX_PAD * 2, 2);
	const panel = panelAt(phases, ms);
	if (!panel) return;
	const left = PAD_X + BOX_PAD;
	g.textAlign = 'left';
	g.font = `800 34px ${PB_CARD_FONT_FAMILY[look.font]}`;
	g.fillStyle = look.accentColor;
	const label = look.phaseLabels[panel.phase];
	g.fillText(label, left, top + 58);
	const caseName = look.phaseCases?.[panel.phase];
	if (caseName) {
		const x = left + g.measureText(label).width;
		g.fillStyle = hexToRgba(look.textColor, 0.8);
		g.fillText(` · ${caseName}`, x, top + 58);
	}

	const {size, rows, places} = movesLayout(g, phases);
	const spots = places[panel.phase];
	const current = panel.begun - 1;
	const page = Math.floor((spots[Math.max(0, current)]?.row ?? 0) / rows);
	phases[panel.phase].forEach((move, i) => {
		const row = spots[i].row - page * rows;
		if (row < 0 || row >= rows) return;
		const x = left + spots[i].x;
		const y = top + 58 + size * 1.3 + row * size * MOVE_LINE_EM;
		g.font = moveFont(size, i === current ? 700 : 500);
		if (i === current) {
			g.fillStyle = look.accentColor;
			g.beginPath();
			g.roundRect(x - size * 0.22, y - size * 0.92, g.measureText(move.text).width + size * 0.44, size * 1.2, 8);
			g.fill();
		}
		g.fillStyle = i === current ? inkOn(look.accentColor) : hexToRgba(look.textColor, i < current ? 0.92 : 0.4);
		g.fillText(move.text, x, y);
	});
}

/** The cube video's box: the cube as large as the box takes in any holding (its frame never cuts it), the moves under it. */
function drawCubeBox(g: CanvasRenderingContext2D, f: ReelFrame, look: ReelLook) {
	g.beginPath();
	g.roundRect(PAD_X, VIDEO_TOP, CONTENT_W, VIDEO_H, VIDEO_RADIUS);
	// Over a scene or photo the box takes the card's own colour back, so the moves read on it.
	if (look.background !== 'theme') {
		g.fillStyle = hexToRgba(look.bgColor, 0.72);
		g.fill();
	}
	g.fillStyle = hexToRgba(look.textColor, 0.035);
	g.fill();
	g.strokeStyle = hexToRgba(look.textColor, 0.12);
	g.lineWidth = 2;
	g.stroke();
	const room = VIDEO_H - (look.moves ? MOVES_H : 0);
	const side = Math.min(CONTENT_W, room) - 16;
	look.cube?.draw(g, PAD_X + (CONTENT_W - side) / 2, VIDEO_TOP + (room - side) / 2, side, f.facelets, f.atMs);
	if (look.moves) drawMoves(g, look, look.moves, f.atMs);
}

function drawLabelRow(g: CanvasRenderingContext2D, look: ReelLook) {
	g.textAlign = 'left';
	g.font = `600 32px ${PB_CARD_FONT_FAMILY[look.font]}`;
	setSpacing(g, 0.12, 32);
	g.fillStyle = hexToRgba(look.textColor, 0.62);
	g.fillText(look.cubeLabel, PAD_X, LABEL_Y);
	setSpacing(g, 0, 0);
}

function drawTime(g: CanvasRenderingContext2D, look: ReelLook, ms: number, {y, size, maxW} = {y: TIME_Y, size: TIME_SIZE, maxW: TIME_MAX_W}) {
	const text = look.formatTime(ms);
	g.textAlign = 'left';
	g.fillStyle = look.textColor;
	fitFont(g, text, 500, MONO, size, maxW, 96);
	setSpacing(g, -0.02, size);
	g.fillText(text, PAD_X - 6, y);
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

/** One frame of the solve, `video` null for the cube video; past its end the clock and the phases hold their final values. */
export function drawSolveFrame(g: CanvasRenderingContext2D, video: CanvasImageSource | null, f: ReelFrame, look: ReelLook) {
	g.drawImage(backdrop(look), 0, 0);
	if (video) drawVideo(g, video, look);
	else drawCubeBox(g, f, look);
	drawLabelRow(g, look);
	const phases = look.pro && look.phaseLabels.length > 0;
	drawTime(g, look, f.elapsedMs, video || phases ? undefined : TIME_ALONE);
	if (phases) {
		drawCells(g, look, [...phaseCells(look, f), {label: 'TPS', value: f.tps.toFixed(1)}], CELLS_Y);
	}
	if (video) look.cube?.draw(g, CUBE_X, CUBE_Y, CUBE_SIDE, f.facelets, f.atMs);
}

/**
 * The closing seconds: the share card (owner, 2026-12-21: the numbers large once the solve is
 * over), fading in over the solve's last frame. `card` is drawn once by the caller.
 */
export function drawEndFrame(g: CanvasRenderingContext2D, card: CanvasImageSource, video: CanvasImageSource | null, last: ReelFrame, look: ReelLook, sec: number) {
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
