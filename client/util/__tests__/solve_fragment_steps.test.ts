// The solve card asks for its solve with the hand-written SOLVE_FRAGMENT, everything else with
// its twin in client/graphql/fragments.graphql. The answer replaces the row the card already
// shows, so a step field only the twin asks for (case_key did) vanishes from an open card.

import {readFileSync} from 'fs';
import {join} from 'path';
import {DocumentNode, FieldNode, FragmentDefinitionNode, parse} from 'graphql';
import {SOLVE_FRAGMENT} from '../graphql/fragments';

function stepFields(document: DocumentNode): string[] {
	const fragment = document.definitions.find(
		(d): d is FragmentDefinitionNode => d.kind === 'FragmentDefinition' && d.name.value === 'SolveFragment'
	);
	const steps = fragment?.selectionSet.selections.find(
		(s): s is FieldNode => s.kind === 'Field' && s.name.value === 'solve_method_steps'
	);
	return (steps?.selectionSet?.selections as FieldNode[]).map((s) => s.name.value).sort();
}

describe('the two copies of SolveFragment', () => {
	it('ask for the same step fields', () => {
		const twin = parse(readFileSync(join(__dirname, '../../graphql/fragments.graphql'), 'utf8'));
		expect(stepFields(SOLVE_FRAGMENT)).toEqual(stepFields(twin));
	});
});
