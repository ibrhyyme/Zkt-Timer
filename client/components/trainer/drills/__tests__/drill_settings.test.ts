import {F2L_SLOTS} from '../../../../util/trainer/case_rows';
import {readDrillChoices, writeDrillChoices} from '../drill_settings';

let kept: Record<string, string> = {};
beforeAll(() => {
	Object.assign(globalThis, {
		localStorage: {getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => (kept[key] = value)},
	});
});
beforeEach(() => {
	kept = {};
});

describe('the settings of the practices', () => {
	it('have no end, all slots and the learned cases at first', () => {
		expect(readDrillChoices()).toEqual({target: null, openSlots: [...F2L_SLOTS], cases: 'learned'});
	});

	it.each([10, 25, 50, null] as const)('keep a chosen target: %s', (target) => {
		writeDrillChoices({target, openSlots: ['front_left'], cases: 'all'});
		expect(readDrillChoices()).toEqual({target, openSlots: ['front_left'], cases: 'all'});
	});

	it('leave the target of an older record, 25 got in there unasked, and keep the rest of it', () => {
		kept.trainer_drill = JSON.stringify({target: 25, openSlots: ['back_left'], cases: 'all'});
		expect(readDrillChoices()).toEqual({target: null, openSlots: ['back_left'], cases: 'all'});
	});

	it('take no target that cannot be chosen', () => {
		kept.trainer_drill = JSON.stringify({goal: 7});
		expect(readDrillChoices().target).toBeNull();
	});
});
