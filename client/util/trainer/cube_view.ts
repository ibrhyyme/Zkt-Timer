/**
 * What the screens that follow a smart cube draw in the cube's place: the 3D cube, a flat picture of the case or
 * nothing. The member picks it in the settings; hidden, the case must still be told some other way.
 *
 * OLL to PLL and endless F2L are not asked here: a flat picture cannot show what they go through, they always
 * have the 3D cube.
 */
import type {TrainerCubeView, TrainerSessionState} from '../../components/trainer/types';

/**
 * - study: the scramble puts the case on the cube in the hand.
 * - endless: the case is only on the screen, with its name and its moves.
 * - attack: only on the screen, and without a word that helps.
 */
export type CubeScreen = 'study' | 'endless' | 'attack';

export function shownCubeView(
	{options, isMoveMasked}: Pick<TrainerSessionState, 'options' | 'isMoveMasked'>,
	screen: CubeScreen
): TrainerCubeView {
	if (options.cubeView !== 'hidden' || screen === 'study') return options.cubeView;
	const told = screen === 'endless' && (options.showCaseName || !isMoveMasked);
	return told ? 'hidden' : '2d';
}
