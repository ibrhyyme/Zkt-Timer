/** The drills with the library's cases, each with the algorithm chosen for it on this device. */
import type {DrillCases} from '../../../components/trainer/drills/drill_settings';
import {
	getBestTime,
	getLearnedStatus,
	getSavedAlgorithms,
	initializeDefaultAlgorithms,
} from '../../../components/trainer/hooks/useAlgorithmData';
import type {CheckedAlgorithm} from '../../../components/trainer/types';
import {algToId} from '../algorithm_engine';
import {CORE_HOLDING} from '../holding';
import {filterForMode, startSetStudyPayload, toCheckedAlgorithm, trainerAlgText} from '../set_queue';
import type {StudySet} from '../../../lib/alg_sets/types';
import {F2LDrill} from './f2l_drill';
import {FlowDrill} from './flow_drill';
import type {DrillCase, F2LSettings, FlowSettings} from './types';

async function readCases(...categories: string[]): Promise<DrillCase[][]> {
	await initializeDefaultAlgorithms();
	const saved = getSavedAlgorithms();
	return categories.map((category) =>
		(saved[category] ?? []).flatMap(({subset, algorithms}) =>
			algorithms.map(({name, algorithm}) => ({category, subset, name, algorithm: trainerAlgText(algorithm)}))
		)
	);
}

/** What an endless practice goes through. While nothing of the category is learned, that is all of it. */
export async function endlessCards(category: string, which: DrillCases): Promise<CheckedAlgorithm[]> {
	const [cases] = await readCases(category);
	const cards = cases.map(({subset, name, algorithm}) =>
		toCheckedAlgorithm({category, subset, case_name: name, algorithm}, getBestTime)
	);
	const learned = cards.filter(({algorithm}) => getLearnedStatus(algToId(algorithm)) === 2);
	return which === 'learned' && learned.length > 0 ? learned : cards;
}

/**
 * What a set's endless practice goes through: the rows picked on the set's page, or all of them, with the
 * set's own algorithms. Only what a smart cube can follow; none when nothing of it can.
 */
export function endlessSetCards(set: StudySet, pickedKeys: Iterable<string>): CheckedAlgorithm[] {
	return filterForMode(startSetStudyPayload(set, getBestTime, pickedKeys).items, 'smart');
}

/** Held with white on top until the cube on the screen says otherwise (DrillCube). */
const holding = CORE_HOLDING;

export async function createFlowDrill(settings: FlowSettings): Promise<FlowDrill> {
	const [olls, plls] = await readCases('OLL', 'PLL');
	return new FlowDrill({olls, plls, holding, settings});
}

export async function createF2LDrill(settings: F2LSettings): Promise<F2LDrill> {
	const [cases, advanced] = await readCases('F2L', 'Advanced F2L');
	return new F2LDrill({cases, advanced, holding, settings});
}
