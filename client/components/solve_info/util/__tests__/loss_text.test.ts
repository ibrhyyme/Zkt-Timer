import { SolveLoss } from '../../../../../shared/util/solve/time_loss';
import { lossAmount, lossReason } from '../loss_text';

const t = (key: string, options?: any) => `${key} ${JSON.stringify(options)}`;
const loss = (over: Partial<SolveLoss>): SolveLoss => ({
	step: 'f2l_1', caseSet: null, caseKey: null, moves: null, cause: 'slow',
	lossMs: 2152, actualMs: 4125, normalMs: 1973, usualMs: 1973, against: 'same', ...over,
} as SolveLoss);

describe('loss text', () => {
	it('shows a slow step\'s loss as the difference of the two times beside it', () => {
		// 4.125 and 1.979 are 2.146 apart but read as 4.12 and 1.97.
		expect(lossAmount(loss({ actualMs: 4125, normalMs: 1979 }), t)).toContain('"time":"+2.15"');
		expect(lossAmount(loss({ actualMs: 4129, normalMs: 1970 }), t)).toContain('"time":"+2.15"');
		expect(lossReason(loss({}), true, t)).toContain('"time":"4.12","usual":"1.97"');
	});

	it('shows the step\'s own loss for any other cause', () => {
		expect(lossAmount(loss({ cause: 'waited', actualMs: 1900, normalMs: 700 }), t)).toContain('"time":"+2.15"');
		expect(lossAmount(loss({ cause: 'undone', actualMs: 1400, normalMs: null }), t)).toContain('"time":"+2.15"');
	});

	it('speaks to the solver only on their own solve', () => {
		const undone = loss({ cause: 'undone', actualMs: 1400, normalMs: null, usualMs: null, against: null, moves: 6 });
		expect(lossReason(undone, true, t)).toMatch(/^solve_info.loss.undone /);
		expect(lossReason(undone, false, t)).toMatch(/^solve_info.loss.undone_other /);
	});

	it('names the general normal of a case that has none of its own', () => {
		const text = lossReason(loss({ step: 'pll', cause: 'slow', against: 'general' }), true, t);
		expect(text).toContain('solve_info.loss.general');
		expect(text).toContain('solve_info.loss.took');
		expect(text).toContain('"step":"PLL","time":"1.97"');
	});
});
