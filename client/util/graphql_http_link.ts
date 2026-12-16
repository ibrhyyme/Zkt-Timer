import {ApolloLink, HttpLink, Operation} from '@apollo/client';
import {getMainDefinition} from '@apollo/client/utilities';
import {createUploadLink} from 'apollo-upload-client';
import {print} from 'graphql';

interface Options {
	uri: string;
	fetch: any;
	credentials: string;
	headers: Record<string, string>;
}

function takesFiles({query}: Operation): boolean {
	const definition = getMainDefinition(query);
	return definition.kind === 'OperationDefinition'
		&& (definition.variableDefinitions || []).some((variable) => /\bUpload\b/.test(print(variable.type)));
}

/**
 * The link that sends operations to the server: multipart for file uploads, plain JSON for the rest.
 *
 * apollo-upload-client aborts its fetch signal after EVERY request, finished ones included. Anything
 * still reading a copy of that response (a browser extension that wraps fetch) then rejects with
 * "AbortError: signal is aborted without reason". Apollo's own HttpLink aborts only a request that is
 * cancelled while running, so it carries everything except uploads; an upload gets no signal at all.
 */
export function createGraphqlHttpLink({uri, fetch, credentials, headers}: Options): ApolloLink {
	const upload = createUploadLink({
		uri,
		credentials,
		headers,
		fetch: (input: RequestInfo, init?: RequestInit) => fetch(input, {...init, signal: undefined}),
	}) as unknown as ApolloLink;

	return ApolloLink.split(takesFiles, upload, new HttpLink({uri, credentials, headers, fetch}));
}
