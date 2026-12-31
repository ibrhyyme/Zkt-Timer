/**
 * Square-1 custom 2D canvas renderer.
 * Port of cstimer image_sq1 + scramble_sq1_new.js.
 *
 * State: Sq1State (util/sq1/sq1_state.ts) — 24 slices (12 top + 12 bottom), each with 4-bit piece id
 * Render: HTML Canvas 2D, two circles side-by-side + middle layer
 */

import React, { useEffect, useRef } from 'react';
import { canvasPixelRatio } from '../../timer/helpers/timer_scale';
import { useTimerScale } from '../../timer/helpers/useTimerScale';
import { useCubePalette } from '../../../util/cube_colors/useCubePalette';
import { SQ1_FACES } from '../../../util/cube_colors/palette';
import { Sq1State, sq1StateFromScramble, sq1PieceFaces } from '../../../util/sq1/sq1_state';

// ==================== Geometry constants ====================

const HSQ3 = Math.sqrt(3) / 2;
const SQA = HSQ3 + 1;
const SQB = SQA * Math.SQRT2;

// Edge polygon (three points - trapezoid)
const EP: number[][] = [
	[0, -0.5, 0.5],
	[0, -SQA, -SQA],
];
// Corner polygon (4 points)
const CP: number[][] = [
	[0, -0.5, -SQA, -SQA],
	[0, -SQA, -SQA, -0.5],
];
// Corner right half
const CPR: number[][] = [
	[0, -0.5, -SQA],
	[0, -SQA, -SQA],
];
// Corner left half
const CPL: number[][] = [
	[0, -SQA, -SQA],
	[0, -SQA, -0.5],
];

// Top-face color indicator (0.66 scale inner)
const EPS = scalePoly(EP, 0.66);
const CPS = scalePoly(CP, 0.66);
const CPRS = scalePoly(CPR, 0.66);
const CPLS = scalePoly(CPL, 0.66);

function scalePoly(poly: number[][], scale: number): number[][] {
	return [poly[0].map(x => x * scale), poly[1].map(y => y * scale)];
}

function rotatePoly(poly: number[][], angle: number): number[][] {
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	const xs = poly[0], ys = poly[1];
	const rx: number[] = new Array(xs.length);
	const ry: number[] = new Array(ys.length);
	for (let i = 0; i < xs.length; i++) {
		rx[i] = xs[i] * c - ys[i] * s;
		ry[i] = xs[i] * s + ys[i] * c;
	}
	return [rx, ry];
}

function drawPoly(
	ctx: CanvasRenderingContext2D,
	color: string,
	poly: number[][],
	trans: [number, number, number], // [scale, offsetX, offsetY]
	outline: string
): void {
	const [scale, ox, oy] = trans;
	ctx.beginPath();
	ctx.moveTo(poly[0][0] * scale + ox * scale, poly[1][0] * scale + oy * scale);
	for (let i = 1; i < poly[0].length; i++) {
		ctx.lineTo(poly[0][i] * scale + ox * scale, poly[1][i] * scale + oy * scale);
	}
	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();
	ctx.strokeStyle = outline;
	ctx.lineWidth = 0.03 * scale;
	ctx.stroke();
}

// ==================== Colours ====================
// The values live in util/cube_colors/palette.ts, where the settings screen can reach them;
// sq1PieceFaces names a piece's faces, this file only looks them up in what the user chose.

// ==================== Draw entire state ====================

function drawState(
	ctx: CanvasRenderingContext2D,
	sc: Sq1State,
	width: number,
	COLORS: Record<string, string>,
	outline: string
): void {
	// All slices (top 12 + bottom 12)
	for (let i = 0; i < 24; i++) {
		const trans: [number, number, number] = i < 12
			? [width, SQB, SQB]
			: [width, SQB * 3, SQB];
		const val = sc.pieceAt(i);
		const faces = sq1PieceFaces(val);
		const colorUD = COLORS[faces[0]];
		const cRot = -(i < 12 ? (i - 1) : (i - 6)) * Math.PI / 6;
		const eRot = -(i < 12 ? i : (i - 5)) * Math.PI / 6;

		if (val % 2 === 1) {
			// Corner — covers 2 slices
			drawPoly(ctx, COLORS[faces[1]], rotatePoly(CPR, cRot), trans, outline);
			drawPoly(ctx, COLORS[faces[2]], rotatePoly(CPL, cRot), trans, outline);
			drawPoly(ctx, colorUD, rotatePoly(CPS, cRot), trans, outline);
			i++; // corner covers 2 slices, skip next
		} else {
			// Edge — 1 slice
			drawPoly(ctx, COLORS[faces[1]], rotatePoly(EP, eRot), trans, outline);
			drawPoly(ctx, colorUD, rotatePoly(EPS, eRot), trans, outline);
		}
	}

	// Middle layer (L/R color bars)
	for (let i = 0; i < 2; i++) {
		const trans: [number, number, number] = i === 0
			? [width, SQB, SQB + SQA]
			: [width, SQB * 3, SQB - SQA - 0.7];
		// Left half (always L)
		drawPoly(ctx, COLORS['L'], [[-SQA, -SQA, -0.5, -0.5], [0, 0.7, 0.7, 0]], trans, outline);
		// Right half — if ml=0 then L (straight), if ml=1 then R (crossed)
		if (sc.ml === 0) {
			drawPoly(ctx, COLORS['L'], [[SQA, SQA, -0.5, -0.5], [0, 0.7, 0.7, 0]], trans, outline);
		} else {
			drawPoly(ctx, COLORS['R'], [[HSQ3, HSQ3, -0.5, -0.5], [0, 0.7, 0.7, 0]], trans, outline);
		}
	}
}

// ==================== Trace overlay (CSP trace) ====================

/** Unit direction of a slot's centre, as drawState places it (y grows downwards). */
function slotDirection(slot: number): [number, number] {
	const angle = (slot < 12 ? slot : slot - 5) * Math.PI / 6;
	return [-Math.sin(angle), -Math.cos(angle)];
}

/**
 * The slice line on both layers and a numbered badge on each labelled piece. The badge
 * sits on the piece's top-colour area, at the middle of the slots the piece fills.
 */
function drawTraceOverlay(
	ctx: CanvasRenderingContext2D,
	sc: Sq1State,
	width: number,
	labels: Record<number, string>,
	sliceColor: string,
	badgeFill: string,
	badgeText: string
): void {
	const centres: [number, number][] = [[SQB, SQB], [SQB * 3, SQB]];
	// Slice: top layer between slots 11|0 and 5|6, bottom between 17|18 and 23|12.
	for (let layer = 0; layer < 2; layer++) {
		const [cx, cy] = centres[layer];
		const [ax, ay] = slotDirection(layer * 12 + (layer ? 5.5 : -0.5));
		ctx.beginPath();
		ctx.moveTo((cx + ax * SQB) * width, (cy + ay * SQB) * width);
		ctx.lineTo((cx - ax * SQB) * width, (cy - ay * SQB) * width);
		ctx.strokeStyle = sliceColor;
		ctx.lineWidth = 0.09 * width;
		ctx.stroke();
	}
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.font = `700 ${0.42 * width}px sans-serif`;
	for (const [key, label] of Object.entries(labels)) {
		const slot = Number(key);
		const base = slot < 12 ? 0 : 12;
		const piece = sc.pieceAt(slot);
		const slots = [slot];
		for (const other of [base + ((slot - base + 1) % 12), base + ((slot - base + 11) % 12)]) {
			if (sc.pieceAt(other) === piece) slots.push(other);
		}
		// A corner's two halves can sit on either side of slot 0: average the directions.
		let dx = 0;
		let dy = 0;
		for (const s of slots) {
			const [x, y] = slotDirection(s);
			dx += x;
			dy += y;
		}
		const norm = Math.hypot(dx, dy) || 1;
		const radius = piece % 2 ? 1.25 : 1.0;
		const [cx, cy] = centres[base ? 1 : 0];
		const x = (cx + (dx / norm) * radius) * width;
		const y = (cy + (dy / norm) * radius) * width;
		ctx.beginPath();
		ctx.arc(x, y, 0.3 * width, 0, Math.PI * 2);
		ctx.fillStyle = badgeFill;
		ctx.fill();
		ctx.fillStyle = badgeText;
		ctx.fillText(label, x, y + 0.02 * width);
	}
}

/** Black or white, whichever reads on a #rrggbb fill. */
function readableOn(hex: string): string {
	const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
	if (!m) return '#ffffff';
	const [r, g, b] = m.slice(1).map((v) => parseInt(v, 16));
	return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000000' : '#ffffff';
}

// ==================== React component ====================

interface Props {
	scramble: string;
	className?: string;
	baseWidth?: number;
	/** Draw this state instead of the scramble's. */
	state?: Sq1State;
	/** CSP trace: slice line plus a badge per slot (any slot of the piece) with its count number. */
	traceLabels?: Record<number, string>;
}

const Sq1Renderer: React.FC<Props> = ({ scramble, className, baseWidth: baseWidthProp, state, traceLabels }) => {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const palette = useCubePalette();
	const timerScale = useTimerScale();

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;

		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		// Canvas size — cstimer 4*sqb*width x 2*sqb*width
		const baseWidth = baseWidthProp ?? 28; // scale factor (optimized for web size)
		const w = 4 * SQB * baseWidth;
		const h = 2 * SQB * baseWidth + baseWidth; // +extra for middle bar

		// Retina/HiDPI
		const dpr = canvasPixelRatio(timerScale);
		canvas.width = w * dpr;
		canvas.height = h * dpr;
		// Preserve aspect ratio when fitting to container (1.74:1 aspect)
		canvas.style.maxWidth = `${w}px`;
		canvas.style.width = '100%';
		canvas.style.height = 'auto';
		canvas.style.aspectRatio = `${w} / ${h}`;
		ctx.scale(dpr, dpr);

		// Clear
		ctx.clearRect(0, 0, w, h);

		const sc = state || sq1StateFromScramble(scramble || '');

		const colors: Record<string, string> = {};
		SQ1_FACES.forEach((face, i) => { colors[face] = palette.sq1[i]; });

		drawState(ctx, sc, baseWidth, colors, palette.outline);
		if (traceLabels) {
			const primary = getComputedStyle(canvas).getPropertyValue('--primary-color').trim();
			const sliceColor = primary ? `rgb(${primary})` : palette.outline;
			drawTraceOverlay(ctx, sc, baseWidth, traceLabels, sliceColor, palette.outline, readableOn(palette.outline));
		}
	}, [scramble, baseWidthProp, palette, state, traceLabels, timerScale]);

	return (
		<canvas
			ref={canvasRef}
			className={className}
			style={{ maxWidth: '100%', height: 'auto', display: 'block', margin: '0 auto' }}
		/>
	);
};

export default Sq1Renderer;
