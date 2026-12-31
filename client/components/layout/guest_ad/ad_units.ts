/** Our AdSense account and its three ad units. An empty number means no ad there. */
export const AD_CLIENT = 'ca-pub-9450540707401620';

export const AD_UNITS = {
	phone: '1443949617',
	desktop: '5191622932',
	page: '6313132914',
};

export type AdUnit = keyof typeof AD_UNITS;

export interface AdSize {
	width: number;
	height: number;
}

/** From the largest down: the first that fits is taken. */
const SIZES: Record<AdUnit, AdSize[]> = {
	phone: [
		{width: 320, height: 100},
		{width: 320, height: 50},
	],
	desktop: [
		{width: 728, height: 90},
		{width: 468, height: 60},
	],
	page: [
		{width: 728, height: 90},
		{width: 468, height: 60},
		{width: 320, height: 100},
	],
};

/** The sign-up row, the space under it and the edges (GuestAd.scss), on top of the ad itself. */
export const ROW_HEIGHT = 34;

/**
 * What has to stay empty beside the block: over it on a computer, where the digits are, and under
 * it on a phone, where the next thing to tap is. The phone's averages give 4px more (GuestAd.scss).
 */
const GAP: Record<AdUnit, number> = {phone: 4, desktop: 12, page: 0};

function roomFor(unit: AdUnit, size: AdSize): number {
	return size.height + ROW_HEIGHT + GAP[unit];
}

export function fitsAd(unit: AdUnit, size: AdSize, width: number, height: number): boolean {
	return width >= size.width && height >= roomFor(unit, size);
}

export function pickAdSize(unit: AdUnit, width: number, height: number): AdSize | null {
	return SIZES[unit].find((size) => fitsAd(unit, size, width, height)) ?? null;
}

/**
 * Pages with an ad at the end of their content, besides the timer. A list of what is allowed:
 * sign-in, legal, settings and purchase pages, practices, battles, rooms and messages have none,
 * and neither does a page added later.
 */
const AD_PAGES = [
	/^\/(help|ranks|scramble|solves|sessions|trainer)$/,
	/^\/(solve|user)\/[^/]+$/,
	/^\/trainer\/(modes|sets|community|algorithms)$/,
	/^\/trainer\/algorithms\/(?!train$)[^/]+$/,
	/^\/trainer\/sets\/[^/]+$/,
	/^\/competitions(\/(?!.*\/judge(\/|$)).+)?$/,
];

export function isAdPage(pathname: string): boolean {
	const path = pathname.replace(/\/+$/, '');
	return AD_PAGES.some((page) => page.test(path));
}
