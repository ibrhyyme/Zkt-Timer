import { applyScramble, FACE_NAMES } from './cube_state';
import { NXN_FACES } from '../cube_colors/palette';

/**
 * An NxN scramble drawn as a flat net, from the top-left of the context:
 *
 *        U
 *    L   F   R   B
 *        D
 *
 * Shared by the scramble preview (NxnRenderer) and the result share card, so the two cannot
 * drift apart.
 */

/** Gap between faces, in facelet widths. */
export const NXN_NET_FACE_GAP = 0.32;

const NET_POSITIONS: Record<string, [number, number]> = {
	U: [1, 0],
	L: [0, 1],
	F: [1, 1],
	R: [2, 1],
	B: [3, 1],
	D: [1, 2],
};

/** The net's width and height for a facelet size. */
export function nxnNetSize(size: number, facelet: number): [number, number] {
	return [(4 * size + 3 * NXN_NET_FACE_GAP) * facelet, (3 * size + 2 * NXN_NET_FACE_GAP) * facelet];
}

/**
 * colors: U R F D L B, as the palette keeps them. A scramble that cannot be parsed draws the
 * solved cube: the truthful answer to "what does this state look like" when there is no state.
 */
export function drawNxnNet(
	ctx: CanvasRenderingContext2D,
	size: number,
	scramble: string,
	facelet: number,
	colors: string[],
	outline: string
) {
	let state;
	try {
		state = applyScramble(size, scramble || '');
	} catch {
		state = applyScramble(size, '');
	}

	const faceSpan = size + NXN_NET_FACE_GAP;
	ctx.lineWidth = Math.max(0.6, facelet * 0.06);
	ctx.lineJoin = 'round';
	ctx.strokeStyle = outline;

	FACE_NAMES.forEach((face, faceIdx) => {
		const [col, row] = NET_POSITIONS[face];
		const originX = col * faceSpan * facelet;
		const originY = row * faceSpan * facelet;
		const stickers = state.faces[faceIdx];

		for (let r = 0; r < size; r++) {
			for (let c = 0; c < size; c++) {
				const letter = stickers[r * size + c];
				const colorIdx = NXN_FACES.indexOf(letter as (typeof NXN_FACES)[number]);
				ctx.fillStyle = colorIdx >= 0 ? colors[colorIdx] : colors[0];
				const x = originX + c * facelet;
				const y = originY + r * facelet;
				ctx.fillRect(x, y, facelet, facelet);
				ctx.strokeRect(x, y, facelet, facelet);
			}
		}
	});
}
