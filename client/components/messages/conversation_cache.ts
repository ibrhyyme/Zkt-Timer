import {gqlQueryTyped} from '../api';
import {ConversationsDocument, ConversationsQuery} from '../../@types/generated/graphql';

export type Conversation = ConversationsQuery['conversations']['conversations'][number];

export interface ConversationLists {
	all: Conversation[] | null;
	requests: Conversation[] | null;
}

// A drawer opened and closed again within this window does not ask twice.
const PREFETCH_FRESH_MS = 30_000;

/**
 * The inbox lists as last seen in this tab, so the messages page draws its rows on the
 * first frame instead of a spinner that fills in a moment later. The server is still
 * asked on every visit and its answer replaces this copy.
 *
 * Client only: written from effects and the nav drawer, never during SSR, where a
 * module-level value would be shared between users.
 */
let cache: {userId: string; lists: ConversationLists; at: number} | null = null;
let prefetching = false;

export function readConversationLists(userId?: string): ConversationLists {
	if (!cache || !userId || cache.userId !== userId) return {all: null, requests: null};
	return cache.lists;
}

export function writeConversationLists(userId: string | undefined, lists: ConversationLists) {
	if (!userId) return;
	cache = {userId, lists, at: Date.now()};
}

export async function fetchConversations(requests: boolean): Promise<Conversation[]> {
	const res = await gqlQueryTyped(ConversationsDocument, {page: 1, requests}, {fetchPolicy: 'no-cache'});
	return (res?.data?.conversations?.conversations || []) as Conversation[];
}

/**
 * Called when the phone nav drawer opens: the messages link is one tap away, and the
 * lists arrive while the finger is still travelling to it.
 */
export function prefetchConversations(userId?: string) {
	if (!userId || prefetching) return;
	if (cache?.userId === userId && Date.now() - cache.at < PREFETCH_FRESH_MS) return;
	prefetching = true;
	Promise.all([fetchConversations(false), fetchConversations(true)])
		.then(([all, requests]) => writeConversationLists(userId, {all, requests}))
		.catch(() => {})
		.finally(() => {
			prefetching = false;
		});
}
