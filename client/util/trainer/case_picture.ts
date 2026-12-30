/**
 * case_picture: a case flat, for whoever studies with a smart cube and has no use for the 3D one. Read off the
 * turns that one is drawn with, so it stands as the cube is to be held, also after an algorithm that leaves the
 * cube turned (heldRotation), which the pattern files keep as it is.
 */
import {CubeModel} from '../../components/timer/smart_cube/cube_view/render/cube_model';
import type {CapLook, CapLooks} from '../../components/timer/smart_cube/cube_view/render/cube_renderer';
import type {CubeFace} from '../../components/trainer/types';
import {modelAfter} from './case_cube';
import type {Holding} from './holding';
import {LL_FACELET_INDICES} from './pattern_utils';

/** The last layer from above, for LLPatternView: U is the colour on top, F the one in front. */
export function lastLayerPicture(turns: string[], {side}: Holding): string {
	const facelets = modelAfter(turns).getFacelets();
	return LL_FACELET_INDICES.map((i) => side[facelets[i] as CubeFace]).join('');
}

/** Top, front and right of 54 facelets, each column by column. */
const THREE_FACES = [0, 18, 9].flatMap((face) => [0, 3, 6, 1, 4, 7, 2, 5, 8].map((place) => face + place));
/** As facelets tell them apart: U a sticker in its colour, R a dimmed one, the rest without one. */
const LOOKS: CapLook[] = ['regular', 'dim', 'ignored', 'invisible'];

/**
 * Three faces in one drawing, for CubeIsometricView, in the cube's own colours: top, front and right, or from
 * `behind` top, back and left. What the stickering dims is in small letters, what it leaves out is X.
 */
export function threeFacePicture(turns: string[], looks: CapLooks | null, behind = false): string {
	const seen = behind ? [...turns, 'y2'] : turns;
	const colors = modelAfter(seen).getFacelets();
	const masked = new CubeModel(3);
	for (const {home, caps} of masked.cubies) {
		for (const cap of caps) cap.color = looks ? LOOKS.indexOf(looks(home, cap.normal)) : 0;
	}
	seen.forEach((turn) => masked.applyMove(turn));
	const lookAt = masked.getFacelets();
	return THREE_FACES.map((i) => {
		if (lookAt[i] === 'U') return colors[i];
		return lookAt[i] === 'R' ? colors[i].toLowerCase() : 'X';
	}).join('');
}
