import { LossCause, SolveLoss } from '../../../../shared/util/solve/time_loss';
import { getTimeString } from '../../../util/time';
import { getStepDisplayName, STEP_NAME_MAP } from './consts';

type Translate = (key: string, options?: any) => string;

/** How many of a solve's losses the card names. The chart and the table mark these same steps. */
export const SHOWN_LOSSES = 3;

const seconds = (ms: number) => getTimeString(ms / 1000, 2);
/** A time as `seconds` shows it: cut to hundredths. */
const asShown = (ms: number) => Math.floor(Math.round(ms) / 10) * 10;

/** "F2L Slot 3", "PLL T": the name the card's other tabs give the step. */
export function lossStepName(loss: SolveLoss): string {
	return getStepDisplayName({ step_name: loss.step, case_set: loss.caseSet, case_key: loss.caseKey } as any);
}

/** "1.24". A slow step's is the difference of its time and its normal as shown. */
export function lossTime(loss: SolveLoss): string {
	return seconds(loss.cause === 'slow' ? asShown(loss.actualMs) - asShown(loss.normalMs!) : loss.lossMs);
}

/** "+1.24", under the step in the chart and the table. */
export function lossMark(loss: SolveLoss): string {
	return `+${lossTime(loss)}`;
}

/** "+1.24 sn" */
export function lossAmount(loss: SolveLoss, t: Translate): string {
	return t('solve_info.loss.amount', { time: lossMark(loss) });
}

const REASON: Record<LossCause, string> = {
	undone: 'solve_info.loss.undone',
	waited: 'solve_info.loss.waited',
	paused: 'solve_info.loss.paused',
	slow: 'solve_info.loss.slow',
};

/** What the time went to, and what it was measured against. `own`: the reader is the solver. */
export function lossReason(loss: SolveLoss, own: boolean, t: Translate): string {
	const time = seconds(loss.actualMs);
	const vars = { time, usual: loss.normalMs === null ? undefined : seconds(loss.normalMs), moves: loss.moves };
	// Undone moves are the one thing said on somebody else's solve.
	const key = loss.cause === 'undone' && !own ? 'solve_info.loss.undone_other' : REASON[loss.cause];
	if (loss.against !== 'general') return t(key, vars);

	// A case with no normal of its own: the sentence says it was held against all of them.
	const cause = loss.cause === 'slow' ? t('solve_info.loss.took', { time }) : t(key, vars);
	return t('solve_info.loss.general', { cause, step: STEP_NAME_MAP[loss.step] || loss.step, time: seconds(loss.usualMs!) });
}
