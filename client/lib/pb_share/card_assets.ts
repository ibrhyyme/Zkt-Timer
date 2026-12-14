import { PresetBackgroundId, PRESET_STILL_TIME } from '../../components/timer/timer_background/presets/preset_shaders';
import { createPresetRenderer } from '../../components/timer/timer_background/presets/preset_renderer';
import { readThemePalette } from '../../components/timer/timer_background/presets/theme_colors';
import { drawCubePicture } from '../../components/timer/smart_cube/cube_view/render/cube_pictures';
import type { PuzzleSize } from '../../components/timer/smart_cube/cube_view/render/cube_model';
import { drawNxnNet, nxnNetSize } from '../../util/cubes/nxn_net';
import { PB_CARD_FONT_FAMILY, PB_CARD_FONT_WEIGHT, PbCardFont } from './card_style';
import { PB_CARD_HEIGHT, PB_CARD_WIDTH } from './render_card';

/**
 * The pictures the share card is drawn over, loaded once per share panel. Everything here runs
 * on a button press only: nothing draws while the panel is idle.
 */

/**
 * The scene as its still frame at card size, copied into a 2D canvas so the WebGL context can
 * go at once (a page keeps few of them). Null without WebGL2: the card keeps its colour.
 */
export function renderPresetForCard(id: PresetBackgroundId): HTMLCanvasElement | null {
	const source = document.createElement('canvas');
	source.width = PB_CARD_WIDTH;
	source.height = PB_CARD_HEIGHT;
	const renderer = createPresetRenderer(source);
	if (!renderer) return null;
	const out = document.createElement('canvas');
	out.width = PB_CARD_WIDTH;
	out.height = PB_CARD_HEIGHT;
	let ok = false;
	try {
		ok = renderer.draw(id, PB_CARD_WIDTH, PB_CARD_HEIGHT, PRESET_STILL_TIME, readThemePalette());
		// Copied in the same task as the draw, while the WebGL frame is still readable.
		if (ok) out.getContext('2d')?.drawImage(source, 0, 0);
	} finally {
		renderer.dispose();
	}
	return ok ? out : null;
}

/**
 * An image the canvas may export. Asked for with CORS (the server's cors() answers our own
 * origins, the native shell's included), so drawing it does not taint the card; one that fails
 * to load resolves to null and the card goes without it.
 */
export function loadCardImage(url: string | null): Promise<HTMLImageElement | null> {
	if (!url) return Promise.resolve(null);
	return new Promise((resolve) => {
		const img = new Image();
		img.crossOrigin = 'anonymous';
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = url;
	});
}

/** A still from a video background (Pro): its first moment, like a paused timer shows. */
export function loadVideoFrame(url: string | null): Promise<HTMLCanvasElement | null> {
	if (!url) return Promise.resolve(null);
	return new Promise((resolve) => {
		const video = document.createElement('video');
		let settled = false;
		const finish = (result: HTMLCanvasElement | null) => {
			if (settled) return;
			settled = true;
			video.removeAttribute('src');
			video.load();
			resolve(result);
		};
		video.crossOrigin = 'anonymous';
		video.muted = true;
		video.playsInline = true;
		video.preload = 'auto';
		video.onloadeddata = () => {
			video.currentTime = Math.min(0.1, video.duration || 0);
		};
		video.onseeked = () => {
			try {
				const canvas = document.createElement('canvas');
				canvas.width = video.videoWidth;
				canvas.height = video.videoHeight;
				canvas.getContext('2d')?.drawImage(video, 0, 0);
				finish(canvas);
			} catch {
				finish(null);
			}
		};
		video.onerror = () => finish(null);
		setTimeout(() => finish(null), 8000);
		video.src = url;
	});
}

/** Waits for the faces the card draws with, so the first paint is not in a fallback font. */
export async function loadCardFonts(font: PbCardFont): Promise<void> {
	const fonts = (document as any).fonts;
	if (!fonts?.load) return;
	const sample = '0123456789.:ŞĞİÇÖÜşğıçöü';
	try {
		await Promise.all([
			fonts.load(`${PB_CARD_FONT_WEIGHT[font]} 100px ${PB_CARD_FONT_FAMILY[font]}`, sample),
			fonts.load(`500 100px ${PB_CARD_FONT_FAMILY.mono}`, sample),
			fonts.load(`700 100px ${PB_CARD_FONT_FAMILY.mono}`, sample),
		]);
	} catch {
		// A face that will not load leaves its fallback; the card still draws.
	}
}

/** Pixel width the 2D net is drawn at: sharp at the most the card gives it. */
const NET_PIXELS = 1000;
/** Side of the 3D picture, before its empty margin is cut. */
const CUBE_PIXELS = 900;

/** The picture cut to what it draws, so it lines up with the text's left edge. */
function cropToContent(source: CanvasImageSource, w: number, h: number): HTMLCanvasElement | null {
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext('2d');
	if (!ctx) return null;
	ctx.drawImage(source, 0, 0, w, h);
	const { data } = ctx.getImageData(0, 0, w, h);
	let minX = w;
	let minY = h;
	let maxX = -1;
	let maxY = -1;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (data[(y * w + x) * 4 + 3] > 8) {
				if (x < minX) minX = x;
				if (x > maxX) maxX = x;
				if (y < minY) minY = y;
				if (y > maxY) maxY = y;
			}
		}
	}
	if (maxX < 0) return null;
	const out = document.createElement('canvas');
	out.width = maxX - minX + 1;
	out.height = maxY - minY + 1;
	out.getContext('2d')?.drawImage(canvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
	return out;
}

/**
 * A single's scramble as a picture for the card: the 2D net, or the 3D cube with the hints of
 * its hidden faces, in the user's sticker colours. Null when it cannot be drawn (no WebGL for
 * the 3D cube): the card goes without it.
 */
export async function renderScramblePicture(
	view: '2d' | '3d',
	size: PuzzleSize,
	scramble: string,
	colors: string[],
	outline: string
): Promise<HTMLCanvasElement | null> {
	if (view === '2d') {
		const facelet = NET_PIXELS / nxnNetSize(size, 1)[0];
		const [w, h] = nxnNetSize(size, facelet);
		const canvas = document.createElement('canvas');
		canvas.width = Math.ceil(w);
		canvas.height = Math.ceil(h);
		const ctx = canvas.getContext('2d');
		if (!ctx) return null;
		drawNxnNet(ctx, size, scramble, facelet, colors, outline);
		return canvas;
	}
	const url = await drawCubePicture({
		size,
		turns: scramble.split(/\s+/).filter(Boolean),
		pixels: CUBE_PIXELS,
		faceColors: colors,
		hints: true,
		logo: true,
	});
	const img = await loadCardImage(url);
	return img ? cropToContent(img, img.naturalWidth, img.naturalHeight) : null;
}
