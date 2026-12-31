import { CubeRenderer } from '../render/cube_renderer';
import { QUALITY, Stage } from '../render/stage';

const g = global as { window?: unknown };
afterEach(() => {
	delete g.window;
});

/**
 * A view on a device that cannot keep up: every frame takes 50 ms. Returns the resolution and
 * the quality after each verdict, without the canvas.
 */
function onSlowDevice(devicePixelRatio: number, timerScale: number, verdicts = 5) {
	g.window = { devicePixelRatio };
	const stage = Object.create(Stage.prototype);
	Object.assign(stage, {
		quality: 'high',
		config: QUALITY.high,
		cssSize: 1,
		displayScale: 1,
		pixelRatio: devicePixelRatio,
		renderer: { setPixelRatio: () => {}, setSize: () => {} },
	});
	stage.setQuality = (quality: string) => {
		stage.quality = quality;
	};
	stage.resize(300, timerScale);
	const cube = Object.create(CubeRenderer.prototype);
	Object.assign(cube, { stage, lastFrame: 0, frameEma: 0, frameCount: 0, ratioCeiling: Infinity, swapCapMaterials: () => {} });

	const steps = [[stage.currentPixelRatio, stage.quality]];
	let now = 1000;
	cube.adaptToFrameTime(now);
	for (let i = 0; i < verdicts; i++) {
		for (let frame = 0; frame < 45; frame++) cube.adaptToFrameTime((now += 50));
		steps.push([+stage.currentPixelRatio.toFixed(3), stage.quality]);
	}
	return steps;
}

describe('a cube the device cannot draw fast enough', () => {
	it('goes from full resolution straight to the low quality at 100% on a plain screen', () => {
		expect(onSlowDevice(1, 1, 3)).toEqual([[1, 'high'], [1, 'low'], [1, 'low'], [1, 'low']]);
	});

	it('gives up in a larger timer only the pixels the size added, then the quality', () => {
		expect(onSlowDevice(1, 1.1, 3)).toEqual([[1.1, 'high'], [1, 'high'], [1, 'low'], [1, 'low']]);
	});

	it.each([[1, 1.25], [1.25, 1.1], [1.75, 1.1], [2, 1.2]])('stays sharp at pixel ratio %s in a timer at %s', (dpr, scale) => {
		const steps = onSlowDevice(dpr, scale, 12);
		expect(Math.min(...steps.map(([ratio]) => ratio as number))).toBe(1);
		expect(steps[steps.length - 1][1]).toBe('low');
	});

	it('steps down at 100% as it always did', () => {
		expect(onSlowDevice(1.25, 1, 3)).toEqual([[1.25, 'high'], [1, 'high'], [1, 'low'], [1, 'low']]);
		expect(onSlowDevice(1.75, 1, 5).map(([ratio]) => ratio)).toEqual([1.75, 1.5, 1.25, 1, 1, 1]);
		expect(onSlowDevice(1.875, 1, 5).map(([ratio]) => ratio)).toEqual([1.875, 1.625, 1.375, 1.125, 0.875, 0.875]);
	});
});
