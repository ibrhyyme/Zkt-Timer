/** The case as a flat picture, large, where the 3D cube stands otherwise: SVG, so nothing is drawn while it is looked at. */
import React, {memo} from 'react';
import block from '../../../../styles/bem';
import {getStickering, isLLCategory} from '../../../../util/trainer/algorithm_engine';
import {hasOpenBackSlot} from '../../../../util/trainer/case_cube';
import type {CaseDrawing} from '../../../../util/trainer/case_drawing';
import {lastLayerPicture, threeFacePicture} from '../../../../util/trainer/case_picture';
import type {Holding} from '../../../../util/trainer/holding';
import CubeIsometricView from '../CubeIsometricView';
import LLPatternView from '../LLPatternView';

const b = block('trainer');

interface CasePictureProps {
	view: Pick<CaseDrawing, 'turns' | 'looks'> & {category: string; holding: Holding};
}

function CasePicture({view: {category, holding, turns, looks}}: CasePictureProps) {
	if (isLLCategory(category)) {
		return (
			<div className={b('smart-picture')}>
				<LLPatternView
					pattern={lastLayerPicture(turns, holding)}
					topFace={holding.topFace}
					frontFace={holding.frontFace}
					stickering={getStickering(category)}
				/>
			</div>
		);
	}
	const behind = hasOpenBackSlot(turns);
	return (
		<div className={b('smart-picture', {two: behind})}>
			<CubeIsometricView pattern={threeFacePicture(turns, looks)} />
			{behind && <CubeIsometricView pattern={threeFacePicture(turns, looks, true)} />}
		</div>
	);
}

// The screen around it draws again on every turn.
export default memo(CasePicture);
