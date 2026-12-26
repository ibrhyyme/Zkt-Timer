import { isLostPhase, phaseIdToStepKeys } from '../LiveAnalysisLosses';
import { SolveLoss } from '../../../../../shared/util/solve/time_loss';

const lost = (...steps: string[]) => steps.map((step) => ({ step }) as SolveLoss);
const LADDERS = {
	cf_plus_op: ['CF', 'OP'],
	cfop: ['Cross', 'F2L', 'OLL', 'PLL'],
	cffffop: ['Cross', 'F2L_1', 'F2L_2', 'F2L_3', 'F2L_4', 'OLL', 'PLL'],
	cffffoopp: ['Cross', 'F2L_1', 'F2L_2', 'F2L_3', 'F2L_4', 'OLL_EO', 'OLL_CO', 'PLL_CP', 'PLL_EP'],
	roux: ['fb', 'sb', 'cmll', 'lse'],
	zz: ['eoline', 'block_1', 'block_2', 'll'],
};
const marked = (ladder: keyof typeof LADDERS, ...steps: string[]) => LADDERS[ladder].filter((id) => isLostPhase(id, lost(...steps)));

describe('the ladder rows a loss marks', () => {
	it('marks nothing without a loss', () => {
		for (const ladder of Object.keys(LADDERS)) expect(marked(ladder as any)).toEqual([]);
	});

	it('one row per step', () => {
		expect(marked('cffffop', 'f2l_3', 'pll')).toEqual(['F2L_3', 'PLL']);
		expect(marked('roux', 'sb', 'cmll')).toEqual(['sb', 'cmll']);
		expect(marked('zz', 'eoline', 'll')).toEqual(['eoline', 'll']);
	});

	it('a combined row for any step in it', () => {
		expect(marked('cfop', 'f2l_3')).toEqual(['F2L']);
		expect(marked('cf_plus_op', 'cross')).toEqual(['CF']);
		expect(marked('cf_plus_op', 'f2l_4', 'oll')).toEqual(['CF', 'OP']);
	});

	it('both halves of a two-look step', () => {
		expect(marked('cffffoopp', 'oll')).toEqual(['OLL_EO', 'OLL_CO']);
		expect(marked('cffffoopp', 'pll')).toEqual(['PLL_CP', 'PLL_EP']);
	});

	it('knows the steps of every row', () => {
		for (const id of Object.values(LADDERS).flat()) expect(phaseIdToStepKeys(id)).not.toEqual([]);
	});
});
