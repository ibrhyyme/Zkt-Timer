/**
 * hub_rules: pure rules of the trainer shell (trainer-sets 2.2, 2.3, 2.4): which views a
 * signed-out visitor may open and where the study mode switch sits. React free so the rules are
 * testable in node.
 */
import type {TrainerView} from '../types';

/**
 * Views a signed-out visitor may open (2.4): the hub, the Trainers page, the algorithm catalog
 * and each category's page (owner decision 2026-11-04: browsing algorithms needs no account,
 * and it is the page search and AI crawlers should see), the Community Sets list and a shared
 * set's page. Their account-bound actions ask for a login themselves: Start training leads to
 * the locked `training` view, Add to set is hidden, PDF opens the Pro screen, and the detail
 * modal shows only the public alternatives. Training and My Sets stay signed in.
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
 * - `header`: full switch in the header (desktop: the category list, a category and training).
 * - `row`: full width switch under the header (mobile category list and category page).
 * - `chip`: small chip in the header (mobile training).
 * - null: not drawn here. The set lists have no mode, the set page draws its own next to
 *   "Study", the picker has none.
 */
export type StudySwitchPlacement = 'header' | 'row' | 'chip';

export function studySwitchPlacement(view: TrainerView, mobile: boolean): StudySwitchPlacement | null {
	switch (view) {
		case 'catalog':
		case 'selection':
			return mobile ? 'row' : 'header';
		case 'training':
			return mobile ? 'chip' : 'header';
		default:
			return null;
	}
}
