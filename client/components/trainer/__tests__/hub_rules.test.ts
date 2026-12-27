import {accountRequiredKey, isPublicTrainerView, studySwitchPlacement} from '../hub/hub_rules';
import type {TrainerView} from '../types';

const ALL_VIEWS: TrainerView[] = ['landing', 'modes', 'catalog', 'selection', 'training', 'sets', 'set', 'set-add', 'community'];

describe('signed-out access (2.4)', () => {
	it('opens the hub, the Trainers page, the catalog, category pages, Community Sets and a set page to visitors', () => {
		const open = ALL_VIEWS.filter(isPublicTrainerView);
		expect(open.sort()).toEqual(['catalog', 'community', 'landing', 'modes', 'selection', 'set']);
	});

	it('keeps training, My Sets and the set picker signed in', () => {
		expect(isPublicTrainerView('training')).toBe(false);
		expect(isPublicTrainerView('sets')).toBe(false);
		expect(isPublicTrainerView('set-add')).toBe(false);
	});

	it('explains sets on My Sets and the picker, training elsewhere', () => {
		expect(accountRequiredKey('sets')).toBe('account_required.trainer_sets');
		expect(accountRequiredKey('set-add')).toBe('account_required.trainer_sets');
		expect(accountRequiredKey('catalog')).toBe('account_required.trainer');
		expect(accountRequiredKey('selection')).toBe('account_required.trainer');
		expect(accountRequiredKey('training')).toBe('account_required.trainer');
	});
});

describe('study mode switch placement (2.2)', () => {
	it('desktop: in the header on the category list, a category, a set and in training', () => {
		expect(studySwitchPlacement('catalog', false)).toBe('header');
		expect(studySwitchPlacement('selection', false)).toBe('header');
		expect(studySwitchPlacement('set', false)).toBe('header');
		expect(studySwitchPlacement('training', false)).toBe('header');
	});

	it('never on the set lists, they are not part of the Algorithm Trainer', () => {
		for (const mobile of [false, true]) {
			expect(studySwitchPlacement('sets', mobile)).toBeNull();
			expect(studySwitchPlacement('community', mobile)).toBeNull();
		}
	});

	it('mobile: a row on the category list, a category and a set, in the header in training', () => {
		expect(studySwitchPlacement('catalog', true)).toBe('row');
		expect(studySwitchPlacement('selection', true)).toBe('row');
		expect(studySwitchPlacement('set', true)).toBe('row');
		expect(studySwitchPlacement('training', true)).toBe('header');
	});

	it('never on the picker, the hub or the Trainers page', () => {
		for (const mobile of [false, true]) {
			expect(studySwitchPlacement('set-add', mobile)).toBeNull();
			expect(studySwitchPlacement('landing', mobile)).toBeNull();
			expect(studySwitchPlacement('modes', mobile)).toBeNull();
		}
	});
});
