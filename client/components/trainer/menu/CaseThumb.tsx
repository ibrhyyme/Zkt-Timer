/**
 * A case picture of the menu, sized by its class. It listens for the pattern files itself: they can
 * arrive after the menu is drawn, and not every section that shows a case would draw again.
 */
import React from 'react';
import type {ReactNode} from 'react';
import {getEffectiveOrientation} from '../../../util/trainer/algorithm_engine';
import {useLLPatternsReady} from '../../../util/trainer/ll_patterns';
import {usePuzzlePatternsReady} from '../../../util/trainer/puzzle_patterns';
import {useIsometricPatternsReady} from '../../../util/trainer/isometric_patterns';
import {useTrainerContext} from '../TrainerContext';
import CasePattern from '../common/CasePattern';

interface Props {
	info: {category: string; algorithm: string};
	className: string;
	/** Drawn over the picture (the solved tick). */
	children?: ReactNode;
}

export default function CaseThumb({info, className, children}: Props) {
	const {topFace, frontFace} = getEffectiveOrientation(useTrainerContext().state.options);
	useLLPatternsReady();
	usePuzzlePatternsReady();
	useIsometricPatternsReady();
	return (
		<span className={className}>
			<CasePattern category={info.category} algorithm={info.algorithm} topFace={topFace} frontFace={frontFace} fit />
			{children}
		</span>
	);
}
