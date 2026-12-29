/**
 * What is grey or dim on the cube of a drill. Its pieces are told apart by their colours: a mask of
 * places (case_drawing.ts) does not fit a cube whose pieces are dealt anew.
 */
import {CubeModel} from '../../../components/timer/smart_cube/cube_view/render/cube_model';
import type {CapLooks} from '../../../components/timer/smart_cube/cube_view/render/cube_renderer';
import type {CubeFace, DrillMode} from '../../../components/trainer/types';

/**
 * For a cube shown with these facelets (its own frame), this colour on top. Endless F2L: the last
 * layer's pieces do not matter. OLL to PLL: the ones below are solved.
 */
export function drillLooks(mode: DrillMode, facelets: string, topFace: CubeFace): CapLooks {
	const model = new CubeModel(3);
	model.setFacelets(facelets);
	const top = 'URFDLB'.indexOf(topFace);
	const last = model.cubies.filter(({caps}) => caps.some(({color}) => color === top)).map(({home}) => home);
	const isLast = (home: CapPlace) => last.some((place) => place.equals(home));
	if (mode === 'oll-to-pll') return (home) => (isLast(home) ? 'regular' : 'dim');
	const isCentre = (home: CapPlace) => home.lengthSq() === 1;
	return (home) => (isLast(home) && !isCentre(home) ? 'ignored' : 'regular');
}

type CapPlace = Parameters<CapLooks>[0];
