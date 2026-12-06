import { PresetBackgroundId, PRESET_STILL_TIME } from '../../components/timer/timer_background/presets/preset_shaders';
import { createPresetRenderer } from '../../components/timer/timer_background/presets/preset_renderer';
import { readThemePalette } from '../../components/timer/timer_background/presets/theme_colors';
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
