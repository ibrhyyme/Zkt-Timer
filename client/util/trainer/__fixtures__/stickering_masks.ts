import type {StickeringMaskData} from '../case_cube';

/**
 * cubing.js's 3x3 stickering masks as stickering_remap.ts hands them on, one word per piece in the
 * Reid order and one letter per facelet (r regular, d dim, i ignored; a piece of one letter has
 * the same look all over). cubing.js itself is ESM only and cannot be loaded in these tests.
 */
const MASKS: Record<string, [string, string, string]> = {
	F2L: ['r r r r r r r r r r r r', 'r r r r r r r r', 'r r r r r r'],
	OLL: ['ri ri ri ri d d d d d d d d', 'rii rii rii rii d d d d', 'r d d d d d'],
	OLLCP: ['ri ri ri ri d d d d d d d d', 'r r r r d d d d', 'r d d d d d'],
	PLL: ['dr dr dr dr d d d d d d d d', 'drr drr drr drr d d d d', 'd d d d d d'],
	COLL: ['di di di di d d d d d d d d', 'r r r r d d d d', 'd d d d d d'],
	CMLL: ['r r r r r d r d d d d d', 'r r r r d d d d', 'r d r d r r'],
	ZBLL: ['dr dr dr dr d d d d d d d d', 'r r r r d d d d', 'd d d d d d'],
	WVLS: ['di di di di d d d d r d d d', 'rii rii rii rii r d d d', 'd d d d d d'],
	VLS: ['ri ri ri ri d d d d r d d d', 'rii rii rii rii r d d d', 'r d d d d d'],
	L6E: ['r r r r r d r d d d d d', 'd d d d d d d d', 'r d r d r r'],
};

const LOOK: Record<string, string> = {r: 'regular', d: 'dim', i: 'ignored'};

export function stickeringMask(name: string): StickeringMaskData | null {
	const words = MASKS[name];
	if (!words) return null;
	const orbit = (text: string, facelets: number) => ({
		pieces: text.split(' ').map((word) => ({
			facelets: Array.from({length: facelets}, (_, i) => LOOK[word[i] ?? word[0]]),
		})),
	});
	return {orbits: {EDGES: orbit(words[0], 2), CORNERS: orbit(words[1], 3), CENTERS: orbit(words[2], 1)}};
}
