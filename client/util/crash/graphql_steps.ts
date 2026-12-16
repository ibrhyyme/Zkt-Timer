import {ApolloLink, DocumentNode} from '@apollo/client';
import {onError} from '@apollo/client/link/error';
import {getMainDefinition} from '@apollo/client/utilities';
import {addStep} from './breadcrumbs';

/** "mutation setSetting": the first field, since most of our operations are just called "Query" or "Mutate". */
function nameOf(query: DocumentNode): string {
	const definition = getMainDefinition(query);
	const kind = definition.kind === 'OperationDefinition' ? definition.operation : 'query';
	const field = definition.selectionSet.selections.find((s) => s.kind === 'Field') as any;
	return `${kind} ${field?.name.value || 'unknown'}`;
}

/**
 * Why it failed, in constants only: status, error code or error type. Server messages can
 * quote what the user typed. A 503 whose body says Offline is the service worker's own
 * answer (public/sw.js): the request never left the device.
 */
function outcomeOf(graphQLErrors: readonly any[] | undefined, networkError: any): string {
	const status = networkError?.statusCode;
	const first = graphQLErrors?.[0] || networkError?.result?.errors?.[0];
	if (status === 503 && /^Offline/.test(first?.message || '')) return '503 offline';
	return [status, first?.extensions?.code || (!status && networkError?.name)].filter(Boolean).join(' ') || 'failed';
}

/** Notes failed operations for the crash report. Only looks: results and errors pass through unchanged. */
export function createGraphqlStepLink(): ApolloLink {
	return onError(({operation, graphQLErrors, networkError}) => {
		try {
			addStep('request', `${nameOf(operation.query)} ${outcomeOf(graphQLErrors, networkError)}`);
		} catch (e) {
			// Never turn a failed request into a second failure.
		}
	});
}
