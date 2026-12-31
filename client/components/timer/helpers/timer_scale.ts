// The desktop timer drawn smaller on a small screen and larger on a big one, with CSS
// `zoom` on the timer's root (TimerLayout.scss `--scaled`). The site's top bar keeps its size.
//
// Inside a zoomed element the browser hands out two kinds of numbers. What it measures on
// the screen (pointer positions, getBoundingClientRect, window.innerWidth) is in page pixels;
// what is laid out (clientWidth, computed styles, stored widths) is in the timer's own. Code
// that mixes them goes through timerPoint / timerRect / timerViewport below.
//
// No React and no DOM at import, so the arithmetic runs in node tests.

/** 'auto' follows the window, a number is a percentage picked by hand. 100 draws the timer as it is. */
export type TimerSize = 'auto' | number;

/** What a screen without a choice of its own gets. */
export const DEFAULT_TIMER_SIZE: TimerSize = 'auto';

/** The automatic size never goes past these; growing is kept low on purpose. */
export const AUTO_SCALE_MIN = 0.8;
export const AUTO_SCALE_MAX = 1.1;

/** The sizes offered in the settings, in percent. */
export const TIMER_SIZE_CHOICES = [80, 85, 90, 95, 100, 105, 110, 115, 120, 125];

/** A maximised browser window on a 1920x1080 screen: the size the timer was designed on. */
const DESIGN_WIDTH = 1920;
const DESIGN_HEIGHT = 1032;
/** How much of the difference to that window the scale follows. */
const SHRINK_SHARE = 0.6;
const GROW_SHARE = 1.5;
/** Shrinking stops where the timer's smallest text (11px) would drop under 10 screen pixels. */
const SMALLEST_TEXT_SHARE = 0.9;
/** Chrome's own zoom steps between half and double. */
const BROWSER_ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

const toStep = (scale: number) => Math.round(scale * 20) / 20;

export interface TimerWindow {
	/** The browser window. Unlike the page's own width it stays the same under browser zoom. */
	outerWidth: number;
	outerHeight: number;
	innerWidth: number;
	devicePixelRatio: number;
}

export function autoTimerScale({ outerWidth, outerHeight, innerWidth, devicePixelRatio }: TimerWindow): number {
	// A tab opened in the background reports no window until it is shown (a resize follows).
	if (!outerWidth || !outerHeight || !innerWidth) return 1;

	const ratio = outerWidth / innerWidth;
	const browserZoom = BROWSER_ZOOM_STEPS.reduce((best, step) =>
		Math.abs(step - ratio) < Math.abs(best - ratio) ? step : best
	);
	const fit = Math.min(outerWidth / DESIGN_WIDTH, outerHeight / DESIGN_HEIGHT);
	if (fit >= 1) {
		// Growing takes room on the page itself: browser zoom and a side panel leave less of it
		// than the window has.
		const room = Math.min(fit, innerWidth / DESIGN_WIDTH, outerHeight / ratio / DESIGN_HEIGHT);
		return toStep(Math.min(AUTO_SCALE_MAX, Math.max(1, 1 + GROW_SHARE * (room - 1))));
	}

	// The screen's own density. Never under 1: a side panel narrows the page as zooming in
	// does, and would otherwise pass for a coarser screen.
	const density = Math.max(1, devicePixelRatio / browserZoom);
	const legible = Math.min(1, SMALLEST_TEXT_SHARE / density);
	const scale = toStep(Math.max(AUTO_SCALE_MIN, legible, 1 - SHRINK_SHARE * (1 - fit)));
	// Zoomed out already: do not shrink the same page twice.
	return browserZoom < 1 ? Math.min(1, toStep(scale / browserZoom)) : scale;
}

/** The scale to draw at, from the size picked for this screen and the window it is in. */
export function timerScale(size: TimerSize, win: TimerWindow): number {
	return size === 'auto' ? autoTimerScale(win) : size / 100;
}

/** Sizes are kept per screen: one computer is often used with more than one. */
export function screenKey(screen: { width: number; height: number }): string {
	return `${screen.width}x${screen.height}`;
}

/** Where the pointer is, in the timer's pixels. */
export function timerPoint(event: { clientX: number; clientY: number }, scale: number): { x: number; y: number } {
	return { x: event.clientX / scale, y: event.clientY / scale };
}

/** An element's box on the screen, in the timer's pixels. */
export function timerRect(element: Element, scale: number) {
	const rect = element.getBoundingClientRect();
	return {
		left: rect.left / scale,
		top: rect.top / scale,
		right: rect.right / scale,
		bottom: rect.bottom / scale,
		width: rect.width / scale,
		height: rect.height / scale,
	};
}

/** The browser window's inside, in the timer's pixels. */
export function timerViewport(scale: number): { width: number; height: number } {
	return { width: window.innerWidth / scale, height: window.innerHeight / scale };
}

/**
 * Canvas pixels per CSS pixel. A canvas in a timer drawn larger needs that many more, or it
 * is stretched and goes soft; in a smaller one it keeps what it had.
 */
export function canvasPixelRatio(scale: number): number {
	return (window.devicePixelRatio || 1) * Math.max(1, scale);
}
