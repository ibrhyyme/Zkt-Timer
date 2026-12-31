import { AUTO_SCALE_MAX, autoTimerScale, canvasPixelRatio, screenKey, timerPoint, timerScale, TIMER_SIZE_CHOICES } from '../timer_scale';

/** A maximised window at a browser zoom: the page's width and the pixel ratio follow the zoom. */
const win = (outerWidth: number, outerHeight: number, density = 1, zoom = 1) => ({
	outerWidth,
	outerHeight,
	innerWidth: Math.round(outerWidth / zoom),
	devicePixelRatio: density * zoom,
});

describe('autoTimerScale', () => {
	it('leaves the timer alone on the screen it was designed on', () => {
		expect(autoTimerScale(win(1920, 1032))).toBe(1);
		expect(autoTimerScale(win(1920, 1080))).toBe(1);
	});

	it.each([
		['17 inch at 175%', win(1463, 775, 1.75), 0.85],
		['1536x864', win(1536, 816, 1.25), 0.85],
		['1680x1050', win(1680, 1010), 0.95],
		['1280x720 at 150%', win(1280, 680, 1.5), 0.8],
	])('shrinks on a small screen: %s', (_name, w, expected) => {
		expect(autoTimerScale(w)).toBe(expected);
	});

	it('does not make the smallest text unreadable on a coarse screen', () => {
		expect(autoTimerScale(win(1366, 728))).toBe(0.9);
	});

	it('grows on a big screen, no further than the limit', () => {
		expect(autoTimerScale(win(2048, 1104))).toBe(1.1);
		expect(autoTimerScale(win(2560, 1392))).toBe(AUTO_SCALE_MAX);
		expect(autoTimerScale(win(3840, 2112))).toBe(AUTO_SCALE_MAX);
	});

	it('does not shrink a page that is already zoomed out', () => {
		expect(autoTimerScale(win(1463, 775, 1.75, 0.8))).toBe(1);
		expect(autoTimerScale(win(1463, 775, 1.75, 0.9))).toBeGreaterThan(0.85);
	});

	it('keeps shrinking when the page is zoomed in', () => {
		expect(autoTimerScale(win(1463, 775, 1.75, 1.25))).toBe(0.85);
	});

	it('does not take a side panel for browser zoom', () => {
		const alone = win(1366, 728);
		expect(autoTimerScale({ ...alone, innerWidth: 966 })).toBe(autoTimerScale(alone));
	});

	it('does not grow past the room the page has', () => {
		// 3840x2160 with Chrome at 200%: the page is a 1920 one.
		expect(autoTimerScale(win(3840, 2112, 1, 2))).toBe(1);
		// 2560x1440 with a 1000 px side panel.
		expect(autoTimerScale({ ...win(2560, 1392), innerWidth: 1560 })).toBe(1);
		// 3440x1440 at 150%: wide enough, but not tall enough.
		expect(autoTimerScale(win(3440, 1392, 1, 1.5))).toBe(1);
		// A 32 inch screen with the browser zoom left at 125%.
		expect(autoTimerScale(win(2048, 1104, 1.25, 1.25))).toBe(1);
	});

	it('still grows where zoom or a panel leaves room for it', () => {
		expect(autoTimerScale(win(3840, 2112, 1, 1.5))).toBe(1.1);
		expect(autoTimerScale({ ...win(2560, 1392), innerWidth: 2160 })).toBe(1.1);
		// The frame of a maximised window on Windows counts as part of it.
		expect(autoTimerScale({ ...win(2064, 1120, 1.25), innerWidth: 2048 })).toBe(1.1);
	});

	it('waits for a window that is not on screen yet', () => {
		expect(autoTimerScale({ outerWidth: 0, outerHeight: 0, innerWidth: 0, devicePixelRatio: 1 })).toBe(1);
	});

	it('never gets smaller as the window grows', () => {
		let last = 0;
		for (let w = 1024; w <= 3840; w += 16) {
			const scale = autoTimerScale(win(w, Math.round(w * 0.5375), 1.25));
			expect(scale).toBeGreaterThanOrEqual(last);
			last = scale;
		}
	});
});

describe('timerScale', () => {
	it('takes the picked size over the window', () => {
		expect(timerScale(125, win(1463, 775, 1.75))).toBe(1.25);
		expect(timerScale(100, win(1463, 775, 1.75))).toBe(1);
		expect(timerScale('auto', win(1463, 775, 1.75))).toBe(0.85);
	});

	it('offers the timer as it was among the sizes', () => {
		expect(TIMER_SIZE_CHOICES).toContain(100);
	});
});

it('names a screen by its size', () => {
	expect(screenKey({ width: 1463, height: 823 })).toBe('1463x823');
});

it('gives the pointer in the timer\'s pixels', () => {
	expect(timerPoint({ clientX: 170, clientY: 85 }, 0.85)).toEqual({ x: 200, y: 100 });
	expect(timerPoint({ clientX: 171, clientY: 85 }, 1)).toEqual({ x: 171, y: 85 });
});

describe('canvasPixelRatio', () => {
	const g = global as { window?: unknown };
	beforeEach(() => {
		g.window = { devicePixelRatio: 1.25 };
	});
	afterEach(() => {
		delete g.window;
	});
	it('adds pixels only where the timer is drawn larger', () => {
		expect(canvasPixelRatio(1.2)).toBeCloseTo(1.5);
		expect(canvasPixelRatio(1)).toBe(1.25);
		expect(canvasPixelRatio(0.85)).toBe(1.25);
	});
});
