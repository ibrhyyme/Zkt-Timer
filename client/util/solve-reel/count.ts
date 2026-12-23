import {gqlMutateTyped} from '../../components/api';
import {CountSolveVideoDocument} from '../../@types/generated/graphql';

/** Adds one to the shared or saved total. Best effort: a failed count never bothers the user. */
export function countReel(action: 'shared' | 'saved') {
	gqlMutateTyped(CountSolveVideoDocument, {action}).catch(() => {});
}
