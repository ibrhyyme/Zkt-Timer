/** A case picture of the menu, sized by its class. */
import React from 'react';
import type {ReactNode} from 'react';
import {useTrainerContext} from '../TrainerContext';
import CasePattern from '../common/CasePattern';

interface Props {
	info: {category: string; algorithm: string};
	className: string;
	/** Drawn over the picture (the solved tick). */
	children?: ReactNode;
}

export default function CaseThumb({info, className, children}: Props) {
	const {topFace, frontFace} = useTrainerContext().state.options;
	return (
		<span className={className}>
			<CasePattern category={info.category} algorithm={info.algorithm} topFace={topFace} frontFace={frontFace} fit />
			{children}
		</span>
	);
}
