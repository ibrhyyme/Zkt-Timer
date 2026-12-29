import {useEffect, useState} from 'react';
import {getPuzzleType} from '../../../../util/trainer/algorithm_engine';
import {drillCase, drilledFor, type DrilledCase} from '../../../../util/trainer/drilled_case';
import {useTrainerContext} from '../../TrainerContext';

/**
 * The moves drilled for the case on the screen, random AUF included; null until they are drawn, and
 * for other puzzles than the 3x3. Called once per screen, for every part that shows or follows them
 * (picture, scramble, smart cube). `asWritten`: without the AUF, whatever the setting says.
 */
export function useDrilledCase(asWritten = false): DrilledCase | null {
	const {currentAlgorithm, options} = useTrainerContext().state;
	const randomizeAUF = options.randomizeAUF && !asWritten;
	const [drawn, setDrawn] = useState<DrilledCase | null>(null);

	// A new draw for every case that comes up, the same one again included (each ADVANCE makes a new
	// currentAlgorithm). Nothing else is waited for: the smart cube follows it at once.
	useEffect(() => {
		if (!currentAlgorithm || getPuzzleType(currentAlgorithm.category) !== '3x3x3') return undefined;
		let cancelled = false;
		drillCase(currentAlgorithm, randomizeAUF).then((drilled) => {
			if (!cancelled) setDrawn(drilled);
		});
		return () => {
			cancelled = true;
		};
	}, [currentAlgorithm, randomizeAUF]);

	return drilledFor(drawn, currentAlgorithm);
}
