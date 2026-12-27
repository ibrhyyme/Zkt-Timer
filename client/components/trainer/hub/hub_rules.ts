/**
 * hub_rules: pure rules of the trainer shell (trainer-sets 2.2, 2.3, 2.4): which views a
 * signed-out visitor may open and where the study mode switch sits. React free so the rules are
 * testable in node.
 */
import type {TrainerView} from '../types';

/**
 * Views a signed-out visitor may open (2.4): the menu (`landing`, `modes`), the category list
 * and each category's page (owner decision 2026-11-04: browsing algorithms needs no account,
 * and it is the page search and AI crawlers should see), the Community Sets list and a shared
 * set's page. Their account-bound actions ask for a login themselves: Start training leads to
 * the locked `training` view, Add to set is hidden, PDF opens the Pro screen, and an open
 * case shows only the public alternatives. Training and My Sets stay signed in.
 */
export function isPublicTrainerView(view: TrainerView): boolean {
	return (
		view === 'landing' ||
		view === 'modes' ||
		view === 'catalog' ||
		view === 'selection' ||
		view === 'community' ||
		view === 'set'
	);
}

/** Text of the sign-in screen for a view that needs an account. */
export function accountRequiredKey(view: TrainerView): string {
	return view === 'sets' || view === 'set-add' ? 'account_required.trainer_sets' : 'account_required.trainer';
}

/**
 * Where the study mode switch is drawn (2.2):
 * - `header`: in the header (training; on a desktop the category list and a category too).
 * - `row`: full width switch under the header (mobile category list and category page).
 * - null: not drawn here. The set lists have no mode, the set page draws its own next to
 *   "Study", the picker has none.
 */
export type StudySwitchPlacement = 'header' | 'row';

export function studySwitchPlacement(view: TrainerView, mobile: boolean): StudySwitchPlacement | null {
	switch (view) {
		case 'catalog':
		case 'selection':
			return mobile ? 'row' : 'header';
		case 'training':
			return 'header';
		default:
			return null;
	}
}
