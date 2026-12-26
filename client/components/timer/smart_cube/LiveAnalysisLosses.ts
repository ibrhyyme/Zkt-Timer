import { useEffect, useState } from 'react';
import { Solve } from '../../../../server/schemas/Solve.schema';
import { SolveLoss } from '../../../../shared/util/solve/time_loss';
import { getSolveLosses } from '../../../db/solves/stats/time_loss';
import { afterNextPaint } from '../../../util/after-paint';
import { SHOWN_LOSSES } from '../../solve_info/util/loss_text';

const F2L_PAIRS = ['f2l_1', 'f2l_2', 'f2l_3', 'f2l_4'];

// Row id -> the engine steps it covers. A combined row (F2L in the four-step ladder, CF and
// OP in the two-step one) covers several: it used to borrow a single step's flags, so one
// skipped fourth pair marked the whole F2L row as a skip and dropped its time from the sum.
export function phaseIdToStepKeys(id: string): string[] {
	switch (id) {
		case 'Cross': return ['cross'];
		case 'F2L': return F2L_PAIRS;
		case 'F2L_1': return ['f2l_1'];
		case 'F2L_2': return ['f2l_2'];
		case 'F2L_3': return ['f2l_3'];
		case 'F2L_4': return ['f2l_4'];
		case 'OLL':
		case 'OLL_CO':
			return ['oll'];
		case 'OLL_EO': return ['eo'];
		case 'PLL':
		case 'PLL_EP':
			return ['pll'];
		case 'PLL_CP': return ['cp'];
		case 'CF': return ['cross', ...F2L_PAIRS];
		case 'OP': return ['oll', 'pll'];
		// Roux and ZZ step ids are used verbatim as row ids.
		case 'fb':
		case 'sb':
		case 'cmll':
		case 'lse':
		case 'eoline':
		case 'block_1':
		case 'block_2':
		case 'll':
			return [id];
		default: return [];
	}
}

/** The two-look steps no solve is stored with: the stored step each is the first half of. */
const STORED_STEP: Record<string, string> = { eo: 'oll', cp: 'pll' };

/** Did this row's steps lose time? Half of a two-look OLL or PLL answers for the whole of it. */
export function isLostPhase(id: string, losses: SolveLoss[]): boolean {
	return phaseIdToStepKeys(id).some((key) => losses.some((loss) => loss.step === (STORED_STEP[key] || key)));
}

const NONE: SolveLoss[] = [];

/**
 * The losses a finished solve's card names, largest first. They come after the frame that
 * shows the solve, and a new solve started before then drops them. Worked out again only when
 * the solve itself changes, not with every turn or every change of the solve list.
 */
export function useSolveLosses(solve: Solve | null, enabled: boolean): SolveLoss[] {
	const [found, setFound] = useState<{ id: string; losses: SolveLoss[] } | null>(null);
	const wanted = enabled && !!solve && !solve.dnf;

	useEffect(() => {
		if (!wanted) return undefined;
		let dropped = false;
		afterNextPaint(() => {
			if (!dropped) setFound({ id: solve.id, losses: getSolveLosses(solve, true).slice(0, SHOWN_LOSSES) });
		});
		return () => {
			dropped = true;
		};
	}, [wanted, solve?.id, solve?.solve_method_steps, solve?.smart_turns]);

	return wanted && found?.id === solve.id ? found.losses : NONE;
}
