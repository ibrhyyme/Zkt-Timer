import { createPresetRenderer } from '../../components/timer/timer_background/presets/preset_renderer';
import { PRESET_STILL_TIME, PresetBackgroundId } from '../../components/timer/timer_background/presets/preset_shaders';
import type { PresetPalette, Rgb } from '../../components/timer/timer_background/presets/theme_colors';

/**
 * The story's grounds: each card a still of one of the timer's ready-made scenes, each in its
 * own colours, the way the share picture looks. Fixed dark palettes, not the user's theme, so
 * every card reads white on dark whatever the theme. One still per scene and palette, drawn
 * once and kept as an object URL for the visit; nothing animates.
 */

const SCENES: PresetBackgroundId[] = ['aurora', 'galaxy', 'horizon', 'waves', 'liquid', 'topo', 'bokeh', 'mesh', 'mosaic'];

const PAIRS: [Rgb, Rgb][] = [
	[
		[36, 107, 253],
		[65, 176, 88],
	],
	[
		[162, 89, 255],
		[0, 194, 199],
	],
	[
		[238, 106, 38],
		[226, 51, 67],
	],
	[
		[0, 194, 199],
		[36, 107, 253],
	],
	[
		[226, 51, 67],
		[162, 89, 255],
	],
	[
		[245, 197, 24],
		[238, 106, 38],
	],
	[
		[65, 176, 88],
		[0, 194, 199],
	],
];

/** Still size: 9:16, sharp enough for a phone screen behind a veil. */
const WIDTH = 720;
const HEIGHT = 1280;

export interface YearScene {
	key: string;
	id: PresetBackgroundId;
	palette: PresetPalette;
}

/** The scene of the n-th card: scenes and colour pairs turn at different rates, so neighbours never match. */
export function sceneOfCard(n: number): YearScene {
	const id = SCENES[n % SCENES.length];
	const pair = n % PAIRS.length;
	const [pri, sec] = PAIRS[pair];
	return {
		key: `${id}:${pair}`,
		id,
		palette: { bg: [10, 11, 18], mod: [6, 7, 12], pri, sec, txt: [255, 255, 255], light: false },
	};
}

const stills = new Map<string, Promise<string | null>>();

/** The scene as an image URL; null without WebGL2 (the card keeps its flat ground). */
export function sceneUrl(scene: YearScene): Promise<string | null> {
	let still = stills.get(scene.key);
	if (!still) {
		still = drawStill(scene);
		stills.set(scene.key, still);
	}
	return still;
}

function drawStill(scene: YearScene): Promise<string | null> {
	const canvas = document.createElement('canvas');
	canvas.width = WIDTH;
	canvas.height = HEIGHT;
	const renderer = createPresetRenderer(canvas);
	if (!renderer) return Promise.resolve(null);
	const out = document.createElement('canvas');
	out.width = WIDTH;
	out.height = HEIGHT;
	let ok = false;
	try {
		ok = renderer.draw(scene.id, WIDTH, HEIGHT, PRESET_STILL_TIME, scene.palette);
		// Copied in the same task as the draw, while the WebGL frame is still readable.
		if (ok) out.getContext('2d')?.drawImage(canvas, 0, 0);
	} finally {
		renderer.dispose();
	}
	if (!ok) return Promise.resolve(null);
	return new Promise((resolve) => {
		out.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null), 'image/jpeg', 0.86);
	});
}
