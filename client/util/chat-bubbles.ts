/**
 * Asking the floating chat stack to open a conversation.
 *
 * ChatBubbles lives in Wrapper, so it is a sibling of everything that wants to talk to
 * it rather than an ancestor. A window event is the cheapest honest channel between
 * them: no context provider wrapping the whole app for one feature, and no shared
 * store slice for state that is already local to one component.
 */
export const OPEN_CHAT_BUBBLE_EVENT = 'zkt:open-chat-bubble';

export interface OpenChatBubbleDetail {
	/** Absent when the two have never spoken: the thread is created on first send. */
	conversationId?: string | null;
	userId: string;
	username: string;
	/** The full public user, so the bubble draws the same avatar as everywhere else. */
	user?: any;
}

export function openChatBubble(detail: OpenChatBubbleDetail) {
	if (typeof window === 'undefined') return;
	window.dispatchEvent(new CustomEvent(OPEN_CHAT_BUBBLE_EVENT, {detail}));
}

/**
 * Whether a floating window fits this screen. On a phone the stack gives way to the
 * full screen messages page.
 */
export function bubblesFitScreen(): boolean {
	return typeof window !== 'undefined' && window.innerWidth > 768;
}

// The member's "chat bubbles on screen" switch (Settings > Social, stored on the
// server). On until the preference has loaded, which is the server default too.
let bubblesEnabled = true;
export const CHAT_BUBBLES_PREF_EVENT = 'zkt:chat-bubbles-pref';

export function chatBubblesEnabled(): boolean {
	return bubblesEnabled;
}

export function setChatBubblesEnabled(on: boolean) {
	bubblesEnabled = on;
	if (typeof window === 'undefined') return;
	window.dispatchEvent(new CustomEvent(CHAT_BUBBLES_PREF_EVENT, {detail: on}));
}

/**
 * Whether opening a conversation should use a floating window rather than navigate:
 * the screen has room for one and the member has not switched bubbles off. A message
 * from an admin raises its window regardless (ChatBubbles), this is for the member's
 * own clicks.
 */
export function bubblesAvailable(): boolean {
	return bubblesFitScreen() && bubblesEnabled;
}

/**
 * Opens a conversation with someone picked from outside the inbox (the admin's online
 * list or user panel): a bubble over the current page on a wide screen, the messages
 * page with the person already searched for on a phone or when already there.
 */
export function openDirectMessage(
	history: {push: (path: string) => void; location: {pathname: string}},
	user: {id: string; username?: string | null}
) {
	if (bubblesAvailable() && !history.location.pathname.startsWith('/messages')) {
		openChatBubble({conversationId: null, userId: user.id, username: user.username || '', user});
		return;
	}
	history.push(`/messages/new?to=${encodeURIComponent(user.username || '')}`);
}
