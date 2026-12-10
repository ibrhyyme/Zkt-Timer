import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useHistory, useLocation, useRouteMatch, Link} from 'react-router-dom';
import {
	PaperPlaneRight,
	Prohibit,
	PencilSimpleLine,
	MagnifyingGlass,
	Cube,
	DotsThreeVertical,
	Trash,
	Flag,
	ArrowUUpLeft,
	ArrowDown,
	PencilSimple,
	BellSimple,
	BellSimpleSlash,
	Gif,
	UserCircle,
} from 'phosphor-react';
import {useDispatch} from 'react-redux';
import {openModal} from '../../actions/general';
import ManageUser from '../admin/manage_user/ManageUser';
import Header from '../layout/header/Header';
import MobileNav from '../layout/nav/mobile_nav/MobileNav';
import AvatarImage from '../common/avatar/avatar_image/AvatarImage';
import PresenceDot from './presence_dot/PresenceDot';
import SwipeRow, {SwipeAction} from './swipe_row/SwipeRow';
import WelcomeSurvey from './welcome_survey/WelcomeSurvey';
import AdminTemplates from './admin_templates/AdminTemplates';
import MessageBubble from './message_bubble/MessageBubble';
import AdminTag from './admin_tag/AdminTag';
import Loading from '../common/loading/Loading';
import Empty from '../common/empty/Empty';
import Button from '../common/button/Button';
import IconButton, {BackButton, CloseButton} from '../common/icon_button/IconButton';
import FeatureGuard from '../common/page_disabled/FeatureGuard';
import {gqlMutateTyped, gqlQueryTyped} from '../api';
import {
	ConversationsQuery,
	DmMessagesDocument,
	DmMessagesQuery,
	SendMessageDocument,
	MarkConversationReadDocument,
	SetTypingDocument,
	BlockUserDocument,
	MessageRecipientSearchDocument,
	MessageRecipientSearchQuery,
	UnsendMessageDocument,
	ClearConversationDocument,
	ReportConversationDocument,
	EditMessageDocument,
	AcceptConversationRequestDocument,
	SetConversationMutedDocument,
	SetMessageReactionDocument,
} from '../../@types/generated/graphql';
import {useDmEditListener, useDmMessageListener, useDmReactionListener, useDmPresence, useDmUnsendListener, useTypingIndicator, useReadReceipt, refreshInbox, decrementInbox, useInbox} from '../../util/hooks/useInbox';
import {useKeyboardInset} from '../../util/hooks/useKeyboardInset';
import {useIsMobile} from '../../util/hooks/useIsMobile';
import {fetchConversations, readConversationLists, writeConversationLists} from './conversation_cache';
import {useThreadSwipeBack} from './useThreadSwipeBack';
import {useMe} from '../../util/hooks/useMe';
import {socketClient} from '../../util/socket/socketio';
import {useBackdropClose} from '../../util/hooks/useBackdropClose';
import {getDateFromNow, getFullFormattedDate, getLongDate, getRelativeDayKey, getTimeOfDay, isSameCalendarDay} from '../../util/dates';
import {getTimeString} from '../../util/time';
import {getCubeTypeBucketLabel} from '../../util/cubes/util';
import {toastError} from '../../util/toast';
import {getGqlErrorMessage} from '../../util/gql-error';
import SolvePicker from './SolvePicker';
import GifPicker from '../common/gif/GifPicker';
import GifMedia from '../common/gif/GifMedia';
import {GifItem, gifWaitMinutes, isGifSearchAvailable} from '../../lib/klipy';
import {GIF_PROVIDER_KLIPY} from '../../../shared/gif';
import {WELCOME_MESSAGE_KIND, insertByTime, reopensThread} from '../../../shared/welcome';
import MessageBody from './message_body/MessageBody';
import block from '../../styles/bem';
import './Messages.scss';

const b = block('messages');

type Conversation = ConversationsQuery['conversations']['conversations'][number];
type ServerMessage = DmMessagesQuery['messages']['messages'][number];
/**
 * A message as the thread holds it. One written here shows at once with a local id and
 * a delivery state, and becomes the server's copy when the send answers: the reply
 * appears on the tap, the way every messenger does it, not after the round trip.
 */
type DmMessage = ServerMessage & {local_status?: 'sending' | 'failed'};
type ThreadEntry = {
	messages: DmMessage[];
	accepted: boolean;
	awaitingAccept: boolean;
	replyLocked: boolean;
	closedByAdmin: boolean;
	muted: boolean;
	hasOlder: boolean;
	otherReadAt: Date | null;
};
type RecipientHit = MessageRecipientSearchQuery['messageRecipientSearch'][number];

// /messages/new is the compose screen; the segment can never collide with a uuid.
const COMPOSE_ROUTE = 'new';

// Mirrors REPORT_SNAPSHOT_SIZE on the server. Shown to the reporter so they know
// exactly how much of the conversation they are handing over.
const REPORT_SNAPSHOT_SIZE = 5;

// Mirrors EDIT_WINDOW_MS on the server. Duplicated rather than fetched because it only
// decides whether to draw a button; the server is still the one that enforces it.
const EDIT_WINDOW_MS = 15 * 60 * 1000;

// Matches the inbox panel's compose list, so the two surfaces stay the same shape.
const RECENT_PEOPLE_LIMIT = 6;

type ListFilter = 'all' | 'unread' | 'requests';

// Within this distance of the end the thread counts as read to the bottom.
const STICK_PX = 80;

// The composer grows to about five lines, then scrolls inside.
const COMPOSER_MAX_PX = 120;

// Messages from one person closer together than this read as one run: their bubbles
// stack tight and share a single avatar.
const RUN_GAP_MS = 5 * 60 * 1000;

// A pause longer than this, or a new day, starts a block with its own time label, the
// way Instagram stamps a conversation instead of every bubble.
const BLOCK_GAP_MS = 60 * 60 * 1000;

function timeOf(m: {created_at?: any}): number {
	return new Date(m.created_at).getTime();
}

function startsNewBlock(prev: {created_at?: any} | undefined, m: {created_at?: any}): boolean {
	if (!prev) return true;
	return !isSameCalendarDay(prev.created_at, m.created_at) || timeOf(m) - timeOf(prev) > BLOCK_GAP_MS;
}

function sameRun(a: {sender_id?: string; created_at?: any}, b: {sender_id?: string; created_at?: any}): boolean {
	return a.sender_id === b.sender_id && Math.abs(timeOf(b) - timeOf(a)) < RUN_GAP_MS;
}

// Scrolling this close to the top of a thread asks for the page before it.
const LOAD_OLDER_PX = 200;

/**
 * Lays a fresh newest page over what the thread already holds.
 *
 * Inside the fresh page's time range the server is the truth, so something withdrawn
 * while we were away disappears. Older pages scrolled in earlier stay, and messages
 * still on their way out stay at the end, because the server has not seen them yet.
 */
function mergeFresh(prev: DmMessage[], fresh: DmMessage[]): DmMessage[] {
	const local = prev.filter((m) => m.local_status);
	if (!fresh.length) return local;
	const from = timeOf(fresh[0]);
	const older = prev.filter((m) => !m.local_status && timeOf(m) < from);
	return [...older, ...fresh, ...local];
}

function blockLabel(date: any, t: (key: string) => string): string {
	const day = getRelativeDayKey(date);
	const time = getTimeOfDay(date);
	if (day === 'today') return `${t('messages.today')} ${time}`;
	if (day === 'yesterday') return `${t('messages.yesterday')} ${time}`;
	return `${getLongDate(date)} ${time}`;
}

function SolveCard({solve}: {solve: any}) {
	const {t} = useTranslation();
	const label = getCubeTypeBucketLabel(solve.cube_type, solve.scramble_subset) || solve.cube_type;

	return (
		<Link className={b('solve-card')} to={`/solve/${solve.share_code}`}>
			<div className={b('solve-time')}>{solve.dnf ? 'DNF' : getTimeString(solve.time)}</div>
			<div className={b('solve-meta')}>
				<span>{label}</span>
				<span>{t('messages.view_solve')}</span>
			</div>
		</Link>
	);
}

/**
 * The quoted line shown above a reply.
 *
 * Reads the quoted message's own state rather than a snapshot: if the original was
 * unsent, the quote says so instead of preserving text the sender took back.
 */
function QuotedMessage({quote, mine}: {quote: any; mine: boolean}) {
	const {t} = useTranslation();

	const text = quote.deleted_at
		? t('messages.quote_removed')
		: quote.body || (quote.gif_id ? 'GIF' : quote.solve_id ? t('inbox.sent_a_solve') : '');

	return (
		<div className={b('quote', {mine})}>
			<span className={b('quote-name')}>{quote.sender?.username || ''}</span>
			<span className={b('quote-text')}>{text}</span>
		</div>
	);
}

function MessagesPage() {
	const {t} = useTranslation();
	const me = useMe();
	const dispatch = useDispatch();
	const inbox = useInbox();
	const requestCount = inbox.request_count;
	const unreadTotal = inbox.unread_total;
	const history = useHistory();
	const location = useLocation();
	const match = useRouteMatch<{conversationId?: string}>();
	const routeId = match.params.conversationId;
	const composing = routeId === COMPOSE_ROUTE;
	const activeId = composing ? undefined : routeId;

	// "unread" narrows what is already loaded; "requests" is a different server query,
	// because the request box is a separate list rather than a subset of the inbox. Both
	// lists are kept, so switching chips shows the other one at once instead of blanking
	// the column and asking the server again. Null means "never loaded yet".
	// Seeded from the tab's last copy (or the nav drawer's prefetch), so the rows are on
	// the first frame; the server's answer replaces them on mount.
	const [lists, setLists] = useState<{all: Conversation[] | null; requests: Conversation[] | null}>(() =>
		readConversationLists(me?.id)
	);
	const [filter, setFilter] = useState<ListFilter>(() => {
		if (typeof window === 'undefined') return 'all';
		return new URLSearchParams(window.location.search).get('requests') === '1' ? 'requests' : 'all';
	});
	const [search, setSearch] = useState('');

	const showRequests = filter === 'requests';
	const shownList = showRequests ? lists.requests : lists.all;
	const listLoading = shownList === null;
	const conversations = shownList || [];
	// Every thread we know about, whichever chip is selected: an open request must still
	// find its row (header name, avatar) while the "all" list is on screen.
	const knownConversations = [...(lists.all || []), ...(lists.requests || [])];

	/**
	 * Patches rows in both lists. A conversation lives in exactly one of them, so the
	 * same map or filter is harmless on the other.
	 */
	const setConversations = useCallback((update: (prev: Conversation[]) => Conversation[]) => {
		setLists((prev) => ({
			all: prev.all && update(prev.all),
			requests: prev.requests && update(prev.requests),
		}));
	}, []);

	const [messages, setMessages] = useState<DmMessage[]>([]);
	const [threadLoading, setThreadLoading] = useState(false);
	// Whether the server holds messages before the oldest one on screen.
	const [hasOlder, setHasOlder] = useState(false);
	// When the other person last read the thread, as the server knew it on load. The
	// socket only reports reads that happen while the page is open.
	const [loadedReadAt, setLoadedReadAt] = useState<Date | null>(null);
	// Starts false so a thread that has not loaded yet is treated as untrusted: links
	// are rendered as plain text until the server says this conversation was accepted.
	const [threadAccepted, setThreadAccepted] = useState(false);
	// The sender's side of the same rule: one message into a request box, then wait.
	const [awaitingAccept, setAwaitingAccept] = useState(false);
	// Read-only for this side: the answered welcome message (shared/welcome.ts).
	const [replyLocked, setReplyLocked] = useState(false);
	// The lock comes from an admin deleting the thread: point the member to support.
	const [closedByAdmin, setClosedByAdmin] = useState(false);
	const [threadMuted, setThreadMuted] = useState(false);
	const [accepting, setAccepting] = useState(false);
	// Only one row may sit open; the list owns that, not the row.
	const [swipedRow, setSwipedRow] = useState<string | null>(null);
	// The message the composer is currently answering, or null for a normal message.
	const [replyTo, setReplyTo] = useState<DmMessage | null>(null);
	const [draft, setDraft] = useState('');
	// Arriving from a profile's "Send message" carries the username, so the search is
	// already filled in and the person is one click away.
	const [recipientQuery, setRecipientQuery] = useState(() => {
		if (typeof window === 'undefined') return '';
		return new URLSearchParams(window.location.search).get('to') || '';
	});
	const [recipients, setRecipients] = useState<RecipientHit[]>([]);
	const [searching, setSearching] = useState(false);
	const [sending, setSending] = useState(false);
	const [pickerOpen, setPickerOpen] = useState(false);
	const [gifOpen, setGifOpen] = useState(false);
	// Decided after mount: the key is a client build define, so SSR cannot know it and
	// rendering the button there would break hydration.
	const [gifAvailable, setGifAvailable] = useState(false);
	useEffect(() => setGifAvailable(isGifSearchAvailable()), []);
	const [picked, setPicked] = useState<RecipientHit | null>(null);
	// Tapping your own bubble reveals its actions; there is no hover on a phone and a
	// long-press would fight the browser's own text selection.
	const [selectedMessage, setSelectedMessage] = useState<string | null>(null);
	const [editingId, setEditingId] = useState<string | null>(null);
	const [editDraft, setEditDraft] = useState('');
	const [savingEdit, setSavingEdit] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const [reportOpen, setReportOpen] = useState(false);
	const [reportReason, setReportReason] = useState('');
	const [reporting, setReporting] = useState(false);
	const [reportSent, setReportSent] = useState(false);
	const reportBackdrop = useBackdropClose(() => setReportOpen(false));
	const reportSentBackdrop = useBackdropClose(() => setReportSent(false));

	const otherTyping = useTypingIndicator(activeId);
	const liveReadAt = useReadReceipt(activeId);
	const otherReadAt =
		liveReadAt && (!loadedReadAt || liveReadAt.getTime() > loadedReadAt.getTime()) ? liveReadAt : loadedReadAt;
	// On a phone this screen is the whole viewport, and the keyboard covers the bottom
	// of it without resizing the WebView. Without subtracting its height the composer,
	// and the newest messages with it, sit behind the keyboard while you type.
	const keyboardInset = useKeyboardInset();
	// On a phone the thread pane slides out after the route has already left it, so it
	// keeps drawing the conversation it held instead of switching to the empty state
	// mid-slide.
	const isMobile = useIsMobile();
	const lastThreadBody = useRef<React.ReactNode>(null);
	// Came in from another page (the nav drawer, a link) rather than a reload: the screen
	// then slides in instead of replacing the last one in a single frame. False on the
	// hydrating render, where the history action is POP, so SSR markup still matches.
	const [entering] = useState(() => history.action === 'PUSH');

	const listRef = useRef<HTMLDivElement>(null);
	const threadRef = useRef<HTMLDivElement>(null);
	// Whether the entry behind the open thread is the list. Swiping back then pops it;
	// a thread opened straight from a link or a notification replaces itself with the
	// list instead, or the swipe would leave the messages page altogether.
	const previousRoute = useRef(routeId);
	const cameFromList = useRef(false);
	useEffect(() => {
		cameFromList.current = previousRoute.current === undefined && routeId !== undefined && history.action === 'PUSH';
		previousRoute.current = routeId;
	}, [routeId]);
	const reducedMotion =
		typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
	useThreadSwipeBack({
		enabled: isMobile && !reducedMotion,
		open: Boolean(activeId) || composing,
		listRef,
		threadRef,
		onBack: () => {
			if (cameFromList.current) history.goBack();
			else history.replace('/messages');
		},
	});
	// Throttle: one "typing" per interval instead of one per keystroke, plus a single
	// "stopped" once the person pauses.
	const typingSentAt = useRef(0);
	const typingStopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const bottomRef = useRef<HTMLDivElement>(null);
	const mounted = useRef(true);
	useEffect(() => () => {
		mounted.current = false;
	}, []);

	const active = knownConversations.find((c) => c.id === activeId);

	// Mirror for event handlers that must read the lists as they are now, not as they
	// were when the handler was created.
	const listsRef = useRef(lists);
	listsRef.current = lists;

	/**
	 * Threads already read in this visit, so going back to one draws it at once. The
	 * server is still asked every time; its answer replaces the copy when it lands.
	 */
	const threadCache = useRef(new Map<string, ThreadEntry>());
	// The thread the screen is showing. A slow answer for a thread the user already
	// left must not land on top of the one they opened after it.
	const shownThread = useRef<string | undefined>(undefined);

	/**
	 * Changes one thread's messages whether or not it is the one on screen. A send
	 * answers after its own round trip, by which time the user may have opened another
	 * thread, and its message must land in the thread it was written in.
	 */
	const patchThread = useCallback((conversationId: string, update: (prev: DmMessage[]) => DmMessage[]) => {
		if (shownThread.current === conversationId) {
			setMessages(update);
			return;
		}
		const cached = threadCache.current.get(conversationId);
		if (cached) threadCache.current.set(conversationId, {...cached, messages: update(cached.messages)});
	}, []);

	/**
	 * The person on the other side of the open thread.
	 *
	 * Falls back to the sender of a message when the inbox list does not contain this
	 * conversation. That is not an edge case: opening a request straight from a link or
	 * the inbox panel leaves the "all" filter loaded, which has no request threads in
	 * it, and the header rendered a blank name and a blank avatar.
	 */
	const threadOther =
		(active?.other_user as any) || (messages.find((m) => m.sender_id !== me?.id)?.sender as any) || null;

	// Everyone in the list, plus whoever is open. The server decides what comes back.
	const onlineIds = useDmPresence(
		knownConversations.map((c) => (c.other_user as any)?.id).filter(Boolean)
	);

	/**
	 * People already in the loaded inbox, newest first. Derived from state that is
	 * already here, so offering the list costs no extra request.
	 */
	const recentPeople = (lists.all || [])
		.map((c) => c.other_user as any)
		.filter((u) => u?.id)
		.slice(0, RECENT_PEOPLE_LIMIT);

	const loadConversations = useCallback(async (requests: boolean) => {
		const rows = await fetchConversations(requests);
		if (!mounted.current) return;
		setLists((prev) => (requests ? {...prev, requests: rows} : {...prev, all: rows}));
	}, []);

	useEffect(() => {
		writeConversationLists(me?.id, lists);
	}, [lists, me?.id]);

	// Both lists up front, side by side, so the first chip switch is already instant.
	useEffect(() => {
		void loadConversations(false);
		void loadConversations(true);
	}, [loadConversations]);

	const fetchThread = useCallback(async (conversationId: string) => {
		const res = await gqlQueryTyped(DmMessagesDocument, {conversationId}, {fetchPolicy: 'no-cache'});
		const data = res?.data?.messages;
		const entry: ThreadEntry = {
			// The API returns newest-first for cursor paging; the thread reads oldest-first.
			messages: [...((data?.messages || []) as DmMessage[])].reverse(),
			accepted: Boolean(data?.accepted),
			awaitingAccept: Boolean(data?.awaiting_accept),
			replyLocked: Boolean(data?.reply_locked),
			closedByAdmin: Boolean(data?.closed_by_admin),
			muted: Boolean(data?.muted),
			hasOlder: Boolean(data?.more_results),
			otherReadAt: data?.other_read_at ? new Date(data.other_read_at) : null,
		};
		threadCache.current.set(conversationId, entry);
		return entry;
	}, []);

	/**
	 * Warms the cache when the pointer reaches a row, so the click that follows opens a
	 * thread that is already here. Costs one request per row actually pointed at.
	 */
	const prefetchThread = useCallback(
		(conversationId: string) => {
			if (threadCache.current.has(conversationId)) return;
			void fetchThread(conversationId).catch(() => {});
		},
		[fetchThread]
	);

	const loadThread = useCallback(
		async (conversationId: string) => {
			shownThread.current = conversationId;
			const cached = threadCache.current.get(conversationId);
			// Drawn from the cache at once when we have it. Otherwise everything is cleared
			// up front, so the previous thread's messages and trust cannot sit under the new
			// one's header while it loads.
			setMessages(cached?.messages || []);
			setThreadAccepted(cached?.accepted || false);
			setAwaitingAccept(cached?.awaitingAccept || false);
			setReplyLocked(cached?.replyLocked || false);
			setClosedByAdmin(cached?.closedByAdmin || false);
			setThreadMuted(cached?.muted || false);
			setHasOlder(cached?.hasOlder || false);
			setLoadedReadAt(cached?.otherReadAt || null);
			setThreadLoading(!cached);
			try {
				const entry = await fetchThread(conversationId);
				if (!mounted.current || shownThread.current !== conversationId) return;
				setMessages((prev) => mergeFresh(prev, entry.messages));
				setThreadAccepted(entry.accepted);
				setAwaitingAccept(entry.awaitingAccept);
				setReplyLocked(entry.replyLocked);
				setClosedByAdmin(entry.closedByAdmin);
				setThreadMuted(entry.muted);
				setHasOlder(entry.hasOlder);
				setLoadedReadAt(entry.otherReadAt);
			} finally {
				if (mounted.current && shownThread.current === conversationId) setThreadLoading(false);
			}
		},
		[fetchThread]
	);

	// Whatever happens in the open thread (a reply, an edit, a reaction) is what the cache
	// should show next time, so it follows the screen rather than the last fetch.
	useEffect(() => {
		// shownThread lags activeId by one effect on a switch: in that commit `messages`
		// still holds the previous thread and must not be filed under the new one.
		if (!activeId || threadLoading || shownThread.current !== activeId) return;
		const cached = threadCache.current.get(activeId);
		if (cached) {
			threadCache.current.set(activeId, {
				...cached,
				messages,
				accepted: threadAccepted,
				replyLocked,
				closedByAdmin,
				muted: threadMuted,
				awaitingAccept,
				hasOlder,
			});
		}
	}, [activeId, threadLoading, messages, threadAccepted, replyLocked, closedByAdmin, threadMuted, awaitingAccept, hasOlder]);

	/**
	 * Catches up after the socket comes back.
	 *
	 * Every event sent while the connection was down is gone for good: a phone that slept
	 * through a reply showed the thread as it was when the screen went dark. Tinode and
	 * Matrix clients ask for what they missed on reconnect; this asks for the newest page
	 * and both lists, which covers the same gap for a thread this size.
	 *
	 * Keyed on a disconnect seen here followed by a connect, not on the manager's
	 * "reconnect": a page sent to the background is disconnected and reconnected by hand
	 * (socketio.ts), which is the commonest gap of all and never fires that event.
	 */
	useEffect(() => {
		const socket = socketClient();
		if (!socket) return;

		let dropped = false;
		const onDisconnect = () => {
			dropped = true;
		};
		const onReconnect = () => {
			if (!dropped) return;
			dropped = false;
			void loadConversations(false);
			void loadConversations(true);
			const conversationId = shownThread.current;
			if (!conversationId) return;
			void fetchThread(conversationId)
				.then((entry) => {
					if (!mounted.current || shownThread.current !== conversationId) return;
					setMessages((prev) => mergeFresh(prev, entry.messages));
					setReplyLocked(entry.replyLocked);
					setClosedByAdmin(entry.closedByAdmin);
					setLoadedReadAt(entry.otherReadAt);
					// Whatever arrived while away was read the moment it appeared here.
					void gqlMutateTyped(MarkConversationReadDocument, {conversationId}).catch(() => {});
				})
				.catch(() => {});
		};

		socket.on('disconnect', onDisconnect);
		socket.on('connect', onReconnect);
		return () => {
			socket.off('disconnect', onDisconnect);
			socket.off('connect', onReconnect);
		};
	}, [loadConversations, fetchThread]);

	/**
	 * Half-written messages, one per thread, for this visit. Opening another thread used
	 * to throw away whatever was typed; now it is waiting when you come back.
	 */
	const drafts = useRef(new Map<string, string>());
	useEffect(() => {
		if (activeId) drafts.current.set(activeId, draft);
	}, [draft]);

	// The page stays mounted between threads now, so per-thread UI has to be put away by
	// hand when another one opens: a half-written message belongs to the thread it was
	// written in, and an open menu or picker to the screen it was opened on.
	useEffect(() => {
		setDraft((activeId && drafts.current.get(activeId)) || '');
		setReplyTo(null);
		setEditingId(null);
		setSelectedMessage(null);
		setMenuOpen(false);
		setPickerOpen(false);
		setGifOpen(false);
	}, [routeId]);

	// Links into the page while it is already open (a profile's "Send message", the
	// request badge) only change the address; the mount-time reads above never see them.
	useEffect(() => {
		const params = new URLSearchParams(location.search);
		const to = params.get('to');
		if (to) {
			setPicked(null);
			setRecipientQuery(to);
		}
		if (params.get('requests') === '1') setFilter('requests');
	}, [location.search]);

	useEffect(() => {
		if (!activeId) {
			shownThread.current = undefined;
			setMessages([]);
			setThreadAccepted(false);
			setAwaitingAccept(false);
			setReplyLocked(false);
			setHasOlder(false);
			setLoadedReadAt(null);
			setThreadLoading(false);
			return;
		}

		void loadThread(activeId);

		// Opening a thread is what clears its unread count, locally and on the server.
		const unread = knownConversations.find((c) => c.id === activeId)?.unread_count || 0;
		void gqlMutateTyped(MarkConversationReadDocument, {conversationId: activeId})
			.then(() => {
				if (unread > 0) decrementInbox(unread);
				if (!mounted.current) return;
				setConversations((prev) =>
					prev.map((c) => (c.id === activeId ? {...c, unread_count: 0} : c))
				);
			})
			.catch(() => {});
	}, [activeId, loadThread]);

	useEffect(() => {
		if (!composing) return;

		const term = recipientQuery.trim();
		if (term.length < 2) {
			setRecipients([]);
			return;
		}

		// Debounced so typing a name is one request, not one per keystroke.
		setSearching(true);
		const timer = setTimeout(async () => {
			try {
				const res = await gqlQueryTyped(MessageRecipientSearchDocument, {query: term}, {fetchPolicy: 'no-cache'});
				setRecipients((res?.data?.messageRecipientSearch || []) as RecipientHit[]);
			} finally {
				setSearching(false);
			}
		}, 280);

		return () => clearTimeout(timer);
	}, [recipientQuery, composing]);

	async function startConversation(userId: string) {
		const body = draft.trim();
		if (!body) return;

		setSending(true);
		try {
			const res = await gqlMutateTyped(SendMessageDocument, {body, recipientId: userId});
			const sent = res?.data?.sendMessage as DmMessage;
			setDraft('');
			setRecipientQuery('');
			setRecipients([]);
			setPicked(null);
			await loadConversations(false);
			void refreshInbox();
			// Settle local state before navigating: a setState in `finally` would land
			// after the route change and warn about updating an unmounted component.
			setSending(false);
			if (sent?.conversation_id) history.push(`/messages/${sent.conversation_id}`);
			return;
		} catch (e) {
			toastError(getGqlErrorMessage(e, t, 'messages.send_failed'));
			setSending(false);
		}
	}

	// The thread the list was last scrolled for. Opening another one jumps to its newest
	// message at once; only a message arriving in the same thread glides.
	const scrolledFor = useRef<string | undefined>(undefined);
	// Whether the reader is at the newest message. Late-loading media only pulls the
	// thread down for someone who was already there, never for someone reading back.
	const atBottom = useRef(true);
	// Someone wrote while the reader was scrolled back through older messages.
	const [newBelow, setNewBelow] = useState(false);
	const keepAtBottom = useCallback(() => {
		const list = bottomRef.current?.parentElement;
		if (list && atBottom.current) list.scrollTop = list.scrollHeight;
	}, []);
	useEffect(() => {
		// scrollIntoView walks up every scrollable ancestor, including the document, so
		// it dragged the whole page down and parked the thread header (back arrow and
		// block button) underneath the fixed site nav, where it could not be clicked.
		// The bubble list is its own scroll container, so move only that one.
		const list = bottomRef.current?.parentElement;
		if (list) {
			const switched = scrolledFor.current !== activeId;
			// Counted from the first render that has messages in it, so a thread that loads
			// after opening also lands at the bottom instead of scrolling down to it.
			if (messages.length > 0) scrolledFor.current = activeId;
			// Reading back through older pages is not interrupted by someone else's reply:
			// it is announced instead, the way Instagram and WhatsApp do. Your own message
			// still takes you down, since you just wrote it at the bottom.
			const last = messages[messages.length - 1];
			if (!switched && !atBottom.current && last && last.sender_id !== me?.id) {
				setNewBelow(true);
				return;
			}
			setNewBelow(false);
			atBottom.current = true;
			list.scrollTo({top: list.scrollHeight, behavior: switched ? 'auto' : 'smooth'});
		}
		// The keyboard shortens the list as well as moving the composer: without this the
		// last message is the one that disappears behind it the moment you tap to reply.
	}, [messages[messages.length - 1]?.id, activeId, keyboardInset]);

	// A failed send adds its notice under the bubble after the jump to the bottom, so the
	// reader who was there is kept there.
	const failedCount = messages.filter((m) => m.local_status === 'failed').length;
	useEffect(() => {
		if (failedCount > 0) keepAtBottom();
	}, [failedCount, keepAtBottom]);

	// Distance from the bottom before an older page lands, put back right after it does so
	// the line being read stays under the reader's eye instead of jumping.
	const olderAnchor = useRef<number | null>(null);
	const loadingOlder = useRef(false);
	useLayoutEffect(() => {
		const list = bottomRef.current?.parentElement;
		if (olderAnchor.current === null || !list) return;
		list.scrollTop = list.scrollHeight - olderAnchor.current;
		olderAnchor.current = null;
	}, [messages]);

	async function loadOlder() {
		const conversationId = activeId;
		const oldest = messages.find((m) => !m.local_status);
		if (!conversationId || !hasOlder || !oldest || loadingOlder.current) return;

		loadingOlder.current = true;
		try {
			const res = await gqlQueryTyped(
				DmMessagesDocument,
				{conversationId, before: oldest.created_at},
				{fetchPolicy: 'no-cache'}
			);
			if (!mounted.current || shownThread.current !== conversationId) return;
			const data = res?.data?.messages;
			const older = [...((data?.messages || []) as DmMessage[])].reverse();
			const list = bottomRef.current?.parentElement;
			if (list) olderAnchor.current = list.scrollHeight - list.scrollTop;
			setMessages((prev) => [...older.filter((o) => !prev.some((p) => p.id === o.id)), ...prev]);
			setHasOlder(Boolean(data?.more_results));
		} catch {
			// Scrolling up again asks again; nothing here is worth an error toast.
		} finally {
			loadingOlder.current = false;
		}
	}

	// The sender withdrew a message: drop it from the open thread and refresh the list
	// preview, which may have been showing the text that no longer exists.
	useDmEditListener(
		useCallback((payload: {conversation_id: string; message: any}) => {
			if (!payload?.message?.id) return;
			// Replace in place: the edited message keeps its position in the thread,
			// because editing is not sending something new.
			setMessages((prev) => prev.map((m) => (m.id === payload.message.id ? {...m, ...payload.message} : m)));
			setConversations((prev) =>
				prev.map((c) =>
					c.id === payload.conversation_id && (c.last_message as any)?.id === payload.message.id
						? {...c, last_message: payload.message}
						: c
				)
			);
		}, [])
	);

	useDmReactionListener(
		useCallback((payload: {message_id: string; reactions: {user_id: string; emoji: string}[]}) => {
			if (!payload?.message_id) return;
			setMessages((prev) =>
				prev.map((m) => (m.id === payload.message_id ? ({...m, reactions: payload.reactions} as DmMessage) : m))
			);
		}, [])
	);

	useDmUnsendListener((payload) => {
		setMessages((prev) => prev.filter((m) => m.id !== payload.message_id));
		void loadConversations(showRequests);
	});

	/**
	 * Same rule as the inbox panel: patch from the event, do not refetch.
	 *
	 * `loadConversations` used to run on every arriving message, which re-read the whole
	 * list to change one row's preview and counter. The event already contains both.
	 * A thread that is not in the loaded list is the only case that needs the server.
	 */
	useDmMessageListener(
		useCallback(
			(incoming: DmMessage) => {
				if (!incoming?.conversation_id) return;

				const reading = incoming.conversation_id === activeId;
				if (reading) {
					setMessages((prev) => {
						if (prev.some((m) => m.id === incoming.id)) return prev;
						// The socket can beat the send's own answer. The local copy it stands
						// for is replaced in place rather than shown twice for a moment.
						const local =
							incoming.sender_id === me?.id
								? prev.findIndex((m) => m.local_status === 'sending' && m.body === incoming.body)
								: -1;
						if (local < 0) return [...prev, incoming];
						const next = [...prev];
						next[local] = incoming;
						return next;
					});
					if (reopensThread(incoming as any)) {
						setReplyLocked(false);
						setClosedByAdmin(false);
					}
					void gqlMutateTyped(MarkConversationReadDocument, {conversationId: activeId}).catch(() => {});
				}

				// Read from the mirror, not from inside the updater: React may run an updater
				// later than this line, so a flag set in there was still false here and every
				// message refetched the whole list.
				const {all, requests} = listsRef.current;
				const known = [...(all || []), ...(requests || [])].some((c) => c.id === incoming.conversation_id);
				if (!known) {
					void loadConversations(Boolean((incoming as any).request));
					return;
				}

				setConversations((prev) => {
					if (!prev.some((c) => c.id === incoming.conversation_id)) return prev;
					const mine = incoming.sender_id === me?.id;
					return prev
						.map((c) =>
							c.id === incoming.conversation_id
								? {
										...c,
										last_message: incoming as any,
										last_message_at: incoming.created_at,
										// Reading the thread right now means it never became unread.
										unread_count: mine || reading ? c.unread_count : c.unread_count + 1,
								  }
								: c
						)
						.sort((x, y) => new Date(y.last_message_at).getTime() - new Date(x.last_message_at).getTime());
				});
			},
			[activeId, me?.id, loadConversations, setConversations]
		)
	);

	// Sending a solve is the one thing a generic chat app cannot do, so it is a first
	// class action: the picker attaches it and sends in the same step, with whatever
	// text is already in the box.
	async function sendSolve(solveId: string) {
		if (sending || !activeId) return;

		const conversationId = activeId;
		setPickerOpen(false);
		setSending(true);
		try {
			const res = await gqlMutateTyped(SendMessageDocument, {
				body: draft.trim(),
				conversationId,
				solveId,
			});
			const sent = res?.data?.sendMessage as DmMessage;
			if (sent) {
				patchThread(conversationId, (prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
			}
			setDraft('');
			void loadConversations(showRequests);
			void refreshInbox();
		} catch (e) {
			toastError(e as Error);
		} finally {
			setSending(false);
		}
	}

	// A GIF goes out on its own, the moment it is tapped, like every messenger does.
	// Whatever is typed stays in the box for the next message.
	async function sendGif(item: GifItem) {
		if (sending || !activeId) return;

		const conversationId = activeId;
		setGifOpen(false);
		setSending(true);
		try {
			const res = await gqlMutateTyped(SendMessageDocument, {
				body: '',
				conversationId,
				replyToId: replyTo?.id,
				gifProvider: GIF_PROVIDER_KLIPY,
				gifId: item.slug,
			});
			const sent = res?.data?.sendMessage as DmMessage;
			if (sent) {
				patchThread(conversationId, (prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
			}
			setReplyTo(null);
			void loadConversations(showRequests);
			void refreshInbox();
		} catch (e) {
			// The spam brake answers with how long is left; say it in the user's language.
			const extensions = (e as any)?.graphQLErrors?.[0]?.extensions;
			if (extensions?.i18nKey === 'gif.cooldown') {
				toastError(t('gif.cooldown', {minutes: gifWaitMinutes(Number(extensions.retry_after) || 60)}));
			} else {
				toastError(e as Error);
			}
		} finally {
			setSending(false);
		}
	}

	// Sends leave one at a time, in the order they were written: two quick messages
	// must not swap places because the second one's request happened to land first.
	const sendQueue = useRef<Promise<void>>(Promise.resolve());
	const localSeq = useRef(0);
	// What each local message was sent with, so "try again" sends exactly the same thing.
	const localVars = useRef(new Map<string, {body: string; conversationId: string; replyToId?: string}>());

	function deliver(localId: string) {
		const vars = localVars.current.get(localId);
		if (!vars) return;

		sendQueue.current = sendQueue.current.then(async () => {
			try {
				const res = await gqlMutateTyped(SendMessageDocument, vars);
				const sent = res?.data?.sendMessage as DmMessage;
				localVars.current.delete(localId);
				if (sent) {
					patchThread(vars.conversationId, (prev) => {
						// The socket echo may already have put the real one in.
						if (prev.some((m) => m.id === sent.id)) return prev.filter((m) => m.id !== localId);
						if (!prev.some((m) => m.id === localId)) return [...prev, sent].sort((x, y) => timeOf(x) - timeOf(y));
						return prev.map((m) => (m.id === localId ? sent : m));
					});
				}
				void loadConversations(showRequests);
				void refreshInbox();
			} catch (e) {
				// Kept on screen, marked, with a way to try again: the text is never lost.
				patchThread(vars.conversationId, (prev) =>
					prev.map((m) => (m.id === localId ? {...m, local_status: 'failed'} : m))
				);
				toastError(getGqlErrorMessage(e, t, 'messages.send_failed'));
			}
		});
	}

	function handleSend() {
		const body = draft.trim();
		if (!body || !activeId || !me) return;

		const localId = `local-${++localSeq.current}`;
		const quote = replyTo
			? {
					id: replyTo.id,
					sender_id: replyTo.sender_id,
					body: replyTo.body,
					deleted_at: null,
					solve_id: (replyTo.solve as any)?.id ?? null,
					gif_id: replyTo.gif_id ?? null,
					sender: {username: (replyTo.sender as any)?.username ?? null},
			  }
			: null;
		const local = {
			id: localId,
			conversation_id: activeId,
			sender_id: me.id,
			body,
			gif_provider: null,
			gif_id: null,
			kind: null,
			created_at: new Date().toISOString(),
			edited_at: null,
			reactions: [],
			reply_to: quote,
			sender: me,
			solve: null,
			local_status: 'sending',
		} as unknown as DmMessage;

		localVars.current.set(localId, {body, conversationId: activeId, replyToId: replyTo?.id});
		setMessages((prev) => [...prev, local]);
		setDraft('');
		setReplyTo(null);
		deliver(localId);
	}

	function retrySend(localId: string) {
		const vars = localVars.current.get(localId);
		if (!vars) return;
		patchThread(vars.conversationId, (prev) =>
			prev.map((m) => (m.id === localId ? {...m, local_status: 'sending'} : m))
		);
		deliver(localId);
	}

	function discardSend(localId: string) {
		const vars = localVars.current.get(localId);
		localVars.current.delete(localId);
		if (vars) patchThread(vars.conversationId, (prev) => prev.filter((m) => m.id !== localId));
	}

	/**
	 * Lets a request through without writing back.
	 *
	 * Also unlocks the other person's composer, so the thread becomes an ordinary
	 * conversation for both sides at the same moment.
	 */
	async function handleAcceptRequest() {
		if (!activeId || accepting) return;

		setAccepting(true);
		try {
			await gqlMutateTyped(AcceptConversationRequestDocument, {conversationId: activeId});
			setThreadAccepted(true);
			setFilter('all');
			void refreshInbox();
			// The thread moves from one list to the other.
			void loadConversations(false);
			void loadConversations(true);
		} catch (e) {
			toastError(e as Error);
		} finally {
			setAccepting(false);
		}
	}

	/**
	 * Silences or unsilences the open thread.
	 *
	 * Nothing is confirmed and nothing is announced: muting is meant to be a quiet,
	 * reversible thing you do for yourself, unlike blocking which the other side
	 * eventually notices.
	 */
	async function handleToggleMute() {
		if (!activeId) return;

		const next = !threadMuted;
		setMenuOpen(false);
		setThreadMuted(next);
		try {
			await gqlMutateTyped(SetConversationMutedDocument, {conversationId: activeId, muted: next});
			setConversations((prev) => prev.map((c) => (c.id === activeId ? {...c, muted: next} : c)));
			// The badge excludes muted threads, so the number changes the moment this does.
			void refreshInbox();
		} catch (e) {
			setThreadMuted(!next);
			toastError(e as Error);
		}
	}

	/**
	 * The four actions a swiped row offers.
	 *
	 * The same four that live behind the menu inside a conversation. Having them only
	 * there meant opening a thread you wanted to mute or delete, which is exactly what
	 * someone avoiding that person does not want to do.
	 */
	function rowActions(c: Conversation): SwipeAction[] {
		const other = c.other_user as any;

		return [
			{
				key: 'mute',
				label: c.muted ? t('messages.unmute') : t('messages.mute'),
				icon: c.muted ? <BellSimple weight="bold" /> : <BellSimpleSlash weight="bold" />,
				onSelect: () => void muteConversation(c.id, !c.muted),
			},
			{
				key: 'report',
				label: t('messages.report'),
				icon: <Flag weight="bold" />,
				onSelect: () => {
					setSwipedRow(null);
					history.push(`/messages/${c.id}`);
					setReportOpen(true);
				},
			},
			{
				key: 'block',
				label: t('messages.block'),
				icon: <Prohibit weight="bold" />,
				tone: 'danger',
				onSelect: () => void blockFromRow(c.id, other),
			},
			{
				key: 'delete',
				label: t('messages.clear_chat'),
				icon: <Trash weight="bold" />,
				tone: 'danger',
				onSelect: () => void clearFromRow(c.id),
			},
		];
	}

	async function muteConversation(conversationId: string, muted: boolean) {
		setSwipedRow(null);
		setConversations((prev) => prev.map((c) => (c.id === conversationId ? {...c, muted} : c)));
		if (conversationId === activeId) setThreadMuted(muted);
		try {
			await gqlMutateTyped(SetConversationMutedDocument, {conversationId, muted});
			void refreshInbox();
		} catch (e) {
			setConversations((prev) => prev.map((c) => (c.id === conversationId ? {...c, muted: !muted} : c)));
			toastError(e as Error);
		}
	}

	async function clearFromRow(conversationId: string) {
		if (!window.confirm(t('messages.clear_confirm'))) return;

		setSwipedRow(null);
		try {
			await gqlMutateTyped(ClearConversationDocument, {conversationId});
			setConversations((prev) => prev.filter((c) => c.id !== conversationId));
			if (conversationId === activeId) history.push('/messages');
			void refreshInbox();
		} catch (e) {
			toastError(e as Error);
		}
	}

	async function blockFromRow(conversationId: string, other: any) {
		if (!other?.id) return;
		if (!window.confirm(t('messages.block_confirm', {name: other.username}))) return;

		setSwipedRow(null);
		try {
			await gqlMutateTyped(BlockUserDocument, {userId: other.id});
			setConversations((prev) => prev.filter((c) => c.id !== conversationId));
			if (conversationId === activeId) history.push('/messages');
			void refreshInbox();
		} catch (e) {
			toastError(e as Error);
		}
	}

	/**
	 * Toggles the caller's reaction. Optimistic, because a reaction that waits for a
	 * round trip before appearing feels broken on a tap.
	 */
	async function handleReact(messageId: string, emoji: string) {
		const meId = me?.id;
		if (!meId) return;

		const before = messages;
		setMessages((prev) =>
			prev.map((m) => {
				if (m.id !== messageId) return m;
				const list = ((m as any).reactions || []) as {user_id: string; emoji: string}[];
				const existing = list.find((r) => r.user_id === meId);
				const without = list.filter((r) => r.user_id !== meId);
				// Same emoji again means "take it back".
				const next = existing?.emoji === emoji ? without : [...without, {user_id: meId, emoji}];
				return {...m, reactions: next} as DmMessage;
			})
		);

		try {
			await gqlMutateTyped(SetMessageReactionDocument, {messageId, emoji});
		} catch (e) {
			setMessages(before);
			toastError(e as Error);
		}
	}

	async function handleBlock() {
		const otherId = threadOther?.id;
		if (!otherId) return;
		if (!window.confirm(t('messages.block_confirm', {name: threadOther?.username}))) return;

		try {
			await gqlMutateTyped(BlockUserDocument, {userId: otherId});
			history.push('/messages');
			void loadConversations(showRequests);
			void refreshInbox();
		} catch (e) {
			toastError(e as Error);
		}
	}

	/**
	 * Whether the edit button is worth showing on this message.
	 *
	 * Mirrors the server's window rather than replacing it. The server decides; this
	 * only avoids offering a button that would be refused, and hides the option on a
	 * message with nothing editable (a shared solve carries no text).
	 */
	function canEdit(m: DmMessage): boolean {
		if (!m.body) return false;
		return Date.now() - new Date(m.created_at).getTime() < EDIT_WINDOW_MS;
	}

	function startEdit(m: DmMessage) {
		setEditingId(m.id);
		setEditDraft(m.body || '');
		setSelectedMessage(null);
	}

	function cancelEdit() {
		setEditingId(null);
		setEditDraft('');
	}

	async function saveEdit(messageId: string) {
		const body = editDraft.trim();
		if (!body || savingEdit) return;

		setSavingEdit(true);
		try {
			const res = await gqlMutateTyped(EditMessageDocument, {messageId, body});
			const updated = res?.data?.editMessage as DmMessage;
			if (updated) {
				setMessages((prev) => prev.map((m) => (m.id === messageId ? {...m, ...updated} : m)));
			}
			cancelEdit();
		} catch (e) {
			// The window may have closed while the box was open, so the refusal is a
			// real outcome rather than a bug: show it and leave the text in place.
			toastError(e as Error);
		} finally {
			setSavingEdit(false);
		}
	}

	/** Withdraws one of your own messages; the server wipes the body, not just a flag. */
	async function handleUnsend(messageId: string) {
		if (!window.confirm(t('messages.unsend_confirm'))) return;

		setMenuOpen(false);
		try {
			await gqlMutateTyped(UnsendMessageDocument, {messageId});
			setMessages((prev) => prev.filter((m) => m.id !== messageId));
			setSelectedMessage(null);
			void loadConversations(showRequests);
		} catch (e) {
			toastError(e as Error);
		}
	}

	function notifyTyping() {
		if (!activeId) return;

		const now = Date.now();
		if (now - typingSentAt.current > 2500) {
			typingSentAt.current = now;
			void gqlMutateTyped(SetTypingDocument, {conversationId: activeId, typing: true}).catch(() => {});
		}

		if (typingStopTimer.current) clearTimeout(typingStopTimer.current);
		typingStopTimer.current = setTimeout(() => {
			typingSentAt.current = 0;
			void gqlMutateTyped(SetTypingDocument, {conversationId: activeId, typing: false}).catch(() => {});
		}, 2500);
	}

	async function handleClearConversation() {
		if (!activeId) return;
		if (!window.confirm(t('messages.clear_confirm'))) return;

		setMenuOpen(false);
		try {
			await gqlMutateTyped(ClearConversationDocument, {conversationId: activeId});
			history.push('/messages');
			void loadConversations(showRequests);
			void refreshInbox();
		} catch (e) {
			toastError(e as Error);
		}
	}

	async function handleReport() {
		if (!activeId || !reportReason.trim()) return;

		setReporting(true);
		try {
			await gqlMutateTyped(ReportConversationDocument, {
				conversationId: activeId,
				reason: reportReason.trim(),
			});
			setReportOpen(false);
			setReportReason('');
			setReportSent(true);
		} catch (e) {
			toastError(e as Error);
		} finally {
			setReporting(false);
		}
	}

	// Search filters what is already loaded rather than asking the server: an inbox is
	// a short list, and a round trip per keystroke would be slower than the filter.
	const query = search.trim().toLowerCase();
	const visibleConversations = conversations.filter((c) => {
		if (filter === 'unread' && c.unread_count === 0) {
			return false;
		}
		if (!query) {
			return true;
		}
		const name = (c.other_user?.username || '').toLowerCase();
		const body = (c.last_message?.body || '').toLowerCase();
		return name.includes(query) || body.includes(query);
	});

	/**
	 * A shared solve shows its time instead of "sent a solve". This is the one place the
	 * inbox can look like it belongs to a timer rather than to any chat app, and the
	 * number is the thing the reader actually wants to see.
	 */
	function previewOf(c: Conversation): string {
		const last = c.last_message;
		if (!last) {
			return '';
		}
		let text = '';
		if (last.body) {
			text = last.body;
		} else if (last.gif_id) {
			text = 'GIF';
		} else if (last.solve) {
			text = t('messages.solve_preview', {
				time: last.solve.dnf ? 'DNF' : getTimeString(last.solve.time),
			});
		}
		// Your own last line says so, or a list of previews reads as if the other person
		// wrote all of them.
		return text && (last as any).sender_id === me?.id ? t('messages.you_prefix', {text}) : text;
	}

	// The composer grows with what is typed, up to a few lines, then scrolls. A fixed
	// two-line box was the tallest thing on a phone's screen before anything was written.
	const composerRef = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		const el = composerRef.current;
		if (!el) return;
		el.style.height = 'auto';
		el.style.height = `${Math.min(el.scrollHeight, COMPOSER_MAX_PX)}px`;
		// A taller box makes the thread shorter: keep the newest message in sight.
		keepAtBottom();
	}, [draft, routeId, keepAtBottom]);

	let listBody = null;
	if (listLoading && conversations.length === 0) {
		listBody = <Loading />;
	} else if (visibleConversations.length === 0) {
		const emptyText = query
			? t('messages.no_search_results')
			: filter === 'requests'
			? t('messages.no_requests')
			: filter === 'unread'
			? t('messages.no_unread')
			: t('inbox.no_messages');
		listBody = <Empty text={emptyText} />;
	} else {
		// A div, not a Link: Avatar renders its own anchor, and an <a> inside an <a>
		// is invalid HTML that browsers resolve inconsistently.
		listBody = visibleConversations.map((c) => (
			<SwipeRow
				key={c.id}
				open={swipedRow === c.id}
				onSwipeOpen={() => setSwipedRow(swipedRow === c.id ? null : c.id)}
				onOpen={() => history.push(`/messages/${c.id}`)}
				actions={rowActions(c)}
			>
				<div
					className={b('row', {active: c.id === activeId, unread: c.unread_count > 0})}
					onPointerEnter={() => prefetchThread(c.id)}
				>
					<span className={b('row-avatar')}>
						<AvatarImage user={c.other_user as any} profile={(c.other_user as any)?.profile} />
						<PresenceDot online={onlineIds.has((c.other_user as any)?.id)} />
					</span>
					<div className={b('row-main')}>
						<div className={b('row-top')}>
							<span className={b('row-name')}>{c.other_user?.username}</span>
							{c.muted && <BellSimpleSlash className={b('row-muted')} weight="bold" />}
						</div>
						<div className={b('row-bottom')}>
							<span className={b('row-preview')}>{previewOf(c)}</span>
							<span className={b('row-date')}>
								{previewOf(c) ? ' · ' : ''}
								{getDateFromNow(c.last_message_at, true)}
							</span>
						</div>
					</div>
					{c.unread_count > 0 && (
						<span className={b('row-badge')}>{c.unread_count > 99 ? '99+' : c.unread_count}</span>
					)}
				</div>
			</SwipeRow>
		));
	}

	// Newest message I sent, so the read mark has exactly one place to live.
	const lastMineId = [...messages].reverse().find((m) => m.sender_id === me?.id)?.id;

	/**
	 * The text box and its tools, shared by an open thread and the compose screen.
	 *
	 * Instagram's arrangement: one framed field with the tools inside it, and the
	 * attachments make way for a written "Send" the moment there is something to send.
	 */
	function renderComposer(opts: {
		disabled: boolean;
		placeholder: string;
		onSend: () => void;
		sendDisabled: boolean;
		attachments: boolean;
		recipient: any;
		username: string;
		onType?: () => void;
	}) {
		const hasText = Boolean(draft.trim());

		return (
			<div className={b('composer')}>
				{pickerOpen && <SolvePicker onPick={sendSolve} onClose={() => setPickerOpen(false)} />}
				{gifOpen && <GifPicker onPick={(item) => void sendGif(item)} onClose={() => setGifOpen(false)} />}
				<div className={b('composer-box', {disabled: opts.disabled})}>
					<AdminTemplates compact username={opts.username} recipient={opts.recipient} onPick={setDraft} />
					<textarea
						ref={composerRef}
						rows={1}
						className={b('composer-input')}
						value={draft}
						disabled={opts.disabled}
						placeholder={opts.placeholder}
						onChange={(e) => {
							setDraft(e.target.value);
							opts.onType?.();
						}}
						onKeyDown={(e) => {
							// Enter sends, Shift+Enter makes a new line: the convention every
							// chat app trained these users on.
							if (e.key === 'Enter' && !e.shiftKey) {
								e.preventDefault();
								opts.onSend();
							}
						}}
					/>
					{hasText || !opts.attachments ? (
						<button
							type="button"
							className={b('composer-send')}
							disabled={opts.sendDisabled}
							onClick={opts.onSend}
						>
							{t('chat_bubbles.send')}
						</button>
					) : (
						<>
							<button
								type="button"
								className={b('composer-icon')}
								title={t('messages.attach_solve')}
								aria-label={t('messages.attach_solve')}
								disabled={sending || replyLocked}
								onClick={() => {
									setGifOpen(false);
									setPickerOpen(!pickerOpen);
								}}
							>
								<Cube weight="regular" />
							</button>
							{gifAvailable && (
								<button
									type="button"
									className={b('composer-icon')}
									title={t('gif.button')}
									aria-label={t('gif.button')}
									disabled={sending || awaitingAccept || replyLocked}
									onClick={() => {
										setPickerOpen(false);
										setGifOpen(!gifOpen);
									}}
								>
									<Gif weight="regular" />
								</button>
							)}
						</>
					)}
				</div>
			</div>
		);
	}

	let threadBody = null;
	if (composing) {
		threadBody = (
			<div className={b('compose')}>
				<div className={b('thread-head')}>
					<BackButton className={b('back')} to="/messages" />
					<span className={b('compose-title')}>{t('messages.new_message')}</span>
				</div>

				{/* Pick the person first, then write: the order every messaging app uses. */}
				{picked ? (
					<div className={b('compose-picked')}>
						<AvatarImage small user={picked as any} profile={(picked as any)?.profile} />
						<span className={b('compose-picked-name')}>{picked.username}</span>
						<CloseButton
							size="sm"
							label={t('messages.change_recipient')}
							onClick={() => setPicked(null)}
						/>
					</div>
				) : (
					<>
						<label className={b('compose-search')}>
							<MagnifyingGlass weight="bold" />
							<input
								autoFocus
								value={recipientQuery}
								placeholder={t('messages.recipient_placeholder')}
								onChange={(e) => setRecipientQuery(e.target.value)}
							/>
						</label>

						<div className={b('compose-results')}>
							{searching && <Loading />}
							{!searching && recipientQuery.trim().length >= 2 && recipients.length === 0 && (
								<p className={b('compose-hint')}>{t('messages.no_recipients')}</p>
							)}

							{/* Before anything is typed, offer the people already in the inbox.
							    This screen is the only compose surface a phone can reach, and it
							    was the one still demanding a name be typed out in full while the
							    desktop panel and the solve-share sheet both offered the list. */}
							{!searching &&
								recipientQuery.trim().length < 2 &&
								(recentPeople.length > 0 ? (
									<>
										<div className={b('compose-section')}>{t('inbox.recent_people')}</div>
										{recentPeople.map((user) => (
											<button
												key={user.id}
												type="button"
												className={b('compose-hit')}
												onClick={() => setPicked(user)}
											>
												<AvatarImage small user={user} profile={user?.profile} />
												<span>{user.username}</span>
											</button>
										))}
									</>
								) : (
									<p className={b('compose-hint')}>{t('messages.recipient_hint')}</p>
								))}

							{recipientQuery.trim().length >= 2 &&
								recipients.map((user) => (
									<button
										key={user.id}
										type="button"
										className={b('compose-hit')}
										onClick={() => setPicked(user)}
									>
										<AvatarImage small user={user as any} profile={(user as any)?.profile} />
										<span>{user.username}</span>
									</button>
								))}
						</div>
					</>
				)}

				{picked && <div className={b('compose-spacer')} />}

				{renderComposer({
					disabled: !picked,
					placeholder: picked ? t('messages.placeholder') : t('messages.pick_recipient_first'),
					onSend: () => {
						if (picked) void startConversation(picked.id);
					},
					sendDisabled: sending || !picked || !draft.trim(),
					attachments: false,
					recipient: picked,
					username: picked?.username || '',
				})}
			</div>
		);
	} else if (!activeId) {
		threadBody = (
			<div className={b('empty-thread')}>
				<span className={b('empty-icon')} aria-hidden="true">
					<PaperPlaneRight weight="light" />
				</span>
				<h2 className={b('empty-title')}>{t('messages.empty_title')}</h2>
				<p className={b('empty-text')}>{t('messages.pick_a_conversation')}</p>
				<Button primary text={t('messages.new_message')} onClick={() => history.push('/messages/new')} />
			</div>
		);
	} else {
		const otherOnline = onlineIds.has(threadOther?.id);

		threadBody = (
			<>
				{/* Drawn straight away from the list row, so opening a thread changes the
				    screen on the click instead of after the messages arrive. */}
				<div className={b('thread-head')}>
					<BackButton className={b('back')} to="/messages" />
					{threadOther && (() => {
						const who = (
							<>
								<span className={b('thread-avatar')}>
									<AvatarImage small user={threadOther} profile={threadOther?.profile} />
									<PresenceDot small online={otherOnline} />
								</span>
								<span className={b('who-text')}>
									<span className={b('who-line')}>
										<span className={b('who-name')}>{threadOther.username}</span>
										<AdminTag user={threadOther} />
									</span>
									{otherOnline && <span className={b('who-status')}>{t('social.online')}</span>}
								</span>
							</>
						);
						// An admin answering the Easter egg replies grants Pro from here (owner,
						// 2026-12-09), so the header opens user management; the profile moves
						// into the menu.
						return me?.admin ? (
							<button
								type="button"
								className={b('who', {button: true})}
								onClick={() => dispatch(openModal(<ManageUser userId={threadOther.id} />, {width: 1100}))}
							>
								{who}
							</button>
						) : (
							<Link className={b('who')} to={`/user/${threadOther.username}`}>
								{who}
							</Link>
						);
					})()}
					{/* Three actions do not fit side by side on a phone, so they live in one
					    menu. Report sits first: it is the one you reach for in a hurry. */}
					<div className={b('thread-menu')}>
						<IconButton
							variant="ghost"
							size="sm"
							label={t('messages.more_actions')}
							icon={<DotsThreeVertical weight="bold" />}
							onClick={() => setMenuOpen(!menuOpen)}
						/>
						{menuOpen && (
							<div className={b('thread-menu-panel')}>
								{me?.admin && threadOther && (
									<button type="button" onClick={() => {setMenuOpen(false); history.push(`/user/${threadOther.username}`);}}>
										<UserCircle weight="bold" />
										{t('common.view_profile')}
									</button>
								)}
								<button type="button" onClick={() => {setMenuOpen(false); setReportOpen(true);}}>
									<Flag weight="bold" />
									{t('messages.report')}
								</button>
								<button type="button" onClick={() => void handleToggleMute()}>
									{threadMuted ? <BellSimple weight="bold" /> : <BellSimpleSlash weight="bold" />}
									{threadMuted ? t('messages.unmute') : t('messages.mute')}
								</button>
								<button type="button" onClick={handleClearConversation}>
									<Trash weight="bold" />
									{t('messages.clear_chat')}
								</button>
								<button type="button" onClick={() => {setMenuOpen(false); void handleBlock();}}>
									<Prohibit weight="bold" />
									{t('messages.block')}
								</button>
							</div>
						)}
					</div>
				</div>
				<div
					className={b('bubbles')}
					onScroll={(e) => {
						const el = e.currentTarget;
						atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
						if (atBottom.current && newBelow) setNewBelow(false);
						if (el.scrollTop < LOAD_OLDER_PX) void loadOlder();
					}}
					// A GIF or picture gets its height only once it loads, after the jump to the
					// newest message: the thread stopped short of the end by that much. Load and
					// media events do not bubble, so they are caught on the way down.
					onLoadCapture={keepAtBottom}
					onLoadedDataCapture={keepAtBottom}
				>
					{threadLoading && messages.length === 0 && <Loading />}
					{messages.map((m, i) => {
						const mine = m.sender_id === me?.id;
						const prev = messages[i - 1];
						const next = messages[i + 1];
						const separator = startsNewBlock(prev, m);
						const joinsPrev = !separator && Boolean(prev) && sameRun(prev, m);
						const joinsNext = Boolean(next) && !startsNewBlock(m, next) && sameRun(m, next);
						const place = joinsPrev && joinsNext ? 'middle' : joinsPrev ? 'last' : joinsNext ? 'first' : 'single';
						// Not on the server yet: nothing to reply to, react to or withdraw.
						const local = m.local_status;

						return (
							<React.Fragment key={m.id}>
								{separator && <div className={b('separator')}>{blockLabel(m.created_at, t)}</div>}
								<div className={b('line', {mine, joined: joinsPrev})}>
									{/* Instagram's rule: the face sits beside the last message of
									    their run, an empty slot keeps the rest of the run aligned. */}
									{!mine && (
										<span className={b('line-avatar')}>
											{!joinsNext && (
												<AvatarImage tiny user={threadOther} profile={threadOther?.profile} />
											)}
										</span>
									)}
									<MessageBubble
										mine={mine}
										myUserId={me?.id}
										reactions={(m as any).reactions || []}
										onReply={() => {
											if (!local) setReplyTo(m);
										}}
										onReact={(emoji) => {
											if (!local) void handleReact(m.id, emoji);
										}}
										onSelect={() => {
											if (mine && !local) setSelectedMessage(selectedMessage === m.id ? null : m.id);
										}}
									>
										<div
											className={b('bubble-inner', {
												mine,
												clickable: mine && !local,
												[place]: true,
												media: !m.body && !(m as any).reply_to,
												pending: local === 'sending',
												failed: local === 'failed',
											})}
											title={getFullFormattedDate(m.created_at)}
										>
											{/* The quoted line, above the reply's own text. */}
											{(m as any).reply_to && <QuotedMessage quote={(m as any).reply_to} mine={mine} />}
											{editingId === m.id ? (
												<div className={b('bubble-edit')} onClick={(e) => e.stopPropagation()}>
													<textarea
														className={b('bubble-edit-input')}
														value={editDraft}
														autoFocus
														onChange={(e) => setEditDraft(e.target.value)}
														onKeyDown={(e) => {
															if (e.key === 'Escape') cancelEdit();
															if (e.key === 'Enter' && !e.shiftKey) {
																e.preventDefault();
																void saveEdit(m.id);
															}
														}}
													/>
													<div className={b('bubble-edit-actions')}>
														<Button small gray text={t('messages.edit_cancel')} onClick={cancelEdit} />
														<Button
															small
															primary
															disabled={savingEdit || !editDraft.trim()}
															text={t('messages.edit_save')}
															onClick={() => void saveEdit(m.id)}
														/>
													</div>
												</div>
											) : (
												m.body && (
													<div className={b('bubble-body')}>
														<MessageBody body={m.body} trusted={threadAccepted} />
													</div>
												)
											)}
											{m.solve && <SolveCard solve={m.solve} />}
											{m.gif_id && (
												<GifMedia className={b('bubble-gif')} provider={m.gif_provider} gifId={m.gif_id} />
											)}
											{/* Both sides see this. A silent edit would let someone change
											    what the other person already read without them knowing. */}
											{m.edited_at && <span className={b('bubble-edited')}>{t('messages.edited')}</span>}
										</div>
										{/* Only on the newest message of mine: a tick under every bubble
										    is noise, and the last one already answers "did they see it". */}
										{local === 'failed' && (
											<span className={b('send-failed')}>
												{t('messages.send_failed')}
												<button type="button" onClick={() => retrySend(m.id)}>
													{t('messages.send_retry')}
												</button>
												<button type="button" onClick={() => discardSend(m.id)}>
													{t('messages.send_discard')}
												</button>
											</span>
										)}
										{mine &&
											otherReadAt &&
											m.id === lastMineId &&
											new Date(m.created_at).getTime() <= otherReadAt.getTime() && (
												<span className={b('read-mark')}>{t('messages.seen')}</span>
											)}
										{mine && selectedMessage === m.id && editingId !== m.id && (
											<div className={b('bubble-actions')}>
												<span className={b('bubble-stamp')}>{getTimeOfDay(m.created_at)}</span>
												{/* Only offered while the window is open. Showing a dead button
												    on an old message and refusing on click would be worse. */}
												{canEdit(m) && (
													<button type="button" className={b('bubble-action')} onClick={() => startEdit(m)}>
														<PencilSimple weight="bold" />
														{t('messages.edit')}
													</button>
												)}
												<button
													type="button"
													className={b('bubble-action')}
													onClick={() => void handleUnsend(m.id)}
												>
													<ArrowUUpLeft weight="bold" />
													{t('messages.unsend')}
												</button>
											</div>
										)}
									</MessageBubble>
								</div>
								{m.kind === WELCOME_MESSAGE_KIND && !mine && (
									<WelcomeSurvey
										messageId={m.id}
										onAnswered={(sent) => {
											setMessages((prev) => insertByTime(prev, sent));
											setReplyLocked(true);
										}}
									/>
								)}
							</React.Fragment>
						);
					})}
					{/* Sits inside the scroll area so it is pinned to the newest message
					    rather than floating over the composer. */}
					{otherTyping && (
						<div className={b('line')}>
							<span className={b('line-avatar')}>
								<AvatarImage tiny user={threadOther} profile={threadOther?.profile} />
							</span>
							<div
								className={b('typing')}
								role="status"
								aria-label={t('messages.typing', {name: threadOther?.username || ''})}
							>
								<span />
								<span />
								<span />
							</div>
						</div>
					)}
					<div ref={bottomRef} />
					{newBelow && (
						<button
							type="button"
							className={b('new-below')}
							onClick={() => {
								const list = bottomRef.current?.parentElement;
								list?.scrollTo({top: list.scrollHeight, behavior: 'smooth'});
							}}
						>
							<ArrowDown weight="bold" />
							{t('messages.new_below')}
						</button>
					)}
				</div>
				{/* A request the reader has not accepted. Instagram's shape: the decision is
				    an explicit bar, not something you stumble into by replying. */}
				{!threadLoading && !threadAccepted && messages.length > 0 && (
					<div className={b('request-bar')}>
						<span className={b('request-bar-text')}>
							{t('messages.request_intro', {name: threadOther?.username || ''})}
						</span>
						<div className={b('request-bar-actions')}>
							<Button
								primary
								disabled={accepting}
								text={t('messages.request_accept')}
								onClick={() => void handleAcceptRequest()}
							/>
							<Button gray text={t('messages.request_delete')} onClick={() => void handleClearConversation()} />
							<Button gray text={t('messages.block')} onClick={() => void handleBlock()} />
						</div>
					</div>
				)}

				{/* Answering something specific: the quote sits directly above the box you
				    type into, so it is obvious what the reply attaches to. */}
				{replyTo && (
					<div className={b('reply-bar')}>
						<div className={b('reply-bar-body')}>
							<span className={b('reply-bar-name')}>
								{replyTo.sender_id === me?.id ? t('messages.reply_to_self') : threadOther?.username}
							</span>
							<span className={b('reply-bar-text')}>
								{replyTo.body || (replyTo.gif_id ? 'GIF' : replyTo.solve ? t('inbox.sent_a_solve') : '')}
							</span>
						</div>
						<CloseButton size="sm" label={t('messages.edit_cancel')} onClick={() => setReplyTo(null)} />
					</div>
				)}

				{closedByAdmin && (
					<div className={b('closed-bar')}>
						<span className={b('closed-bar-text')}>{t('messages.closed_by_admin')}</span>
						<Link className={b('closed-bar-link')} to="/account/support">
							{t('support.title')}
						</Link>
					</div>
				)}

				{renderComposer({
					disabled: awaitingAccept || replyLocked,
					placeholder: replyLocked
						? t('messages.reply_locked')
						: awaitingAccept
						? t('messages.awaiting_accept')
						: t('messages.placeholder'),
					onSend: handleSend,
					sendDisabled: awaitingAccept || replyLocked || !draft.trim(),
					attachments: true,
					recipient: threadOther,
					username: threadOther?.username || '',
					onType: notifyTyping,
				})}
			</>
		);
	}

	if (activeId || composing) lastThreadBody.current = threadBody;
	const threadPane = !activeId && !composing && isMobile ? lastThreadBody.current : threadBody;

	return (
		<div
			className={b({'thread-open': Boolean(activeId) || composing, keyboard: keyboardInset > 0, entering})}
			style={{'--keyboard-h': `${keyboardInset}px`} as React.CSSProperties}
		>
			<Header path="/messages" title={t('messages.page_title')} />
			{/* Every other page picks the mobile nav up from PageTitle. This screen draws
			    its own header instead, so without mounting MobileNav here the edge notch
			    never renders and a phone user has no way back out of the inbox.
			    MobileNav hides itself on desktop and on the timer route. */}
			<MobileNav />
			<div ref={listRef} className={b('list')}>
				<div className={b('list-head')}>
					<h1>{t('messages.page_title')}</h1>
					<IconButton
						variant="ghost"
						label={t('messages.new_message')}
						icon={<PencilSimpleLine weight="regular" />}
						to="/messages/new"
					/>
				</div>

				<label className={b('search')}>
					<MagnifyingGlass weight="bold" />
					<input
						value={search}
						placeholder={t('messages.search_placeholder')}
						onChange={(e) => setSearch(e.target.value)}
					/>
					{search && (
						<CloseButton size="sm" label={t('messages.clear_search')} onClick={() => setSearch('')} />
					)}
				</label>

				{/* Requests used to be a link that swapped the whole list. As a chip it sits
				    beside the other filters, which is where every messenger puts it and where
				    its count is visible without opening anything. */}
				<div className={b('filters')}>
					{([
						{id: 'all' as const, label: t('messages.filter_all'), count: 0},
						{id: 'unread' as const, label: t('messages.filter_unread'), count: unreadTotal},
						{id: 'requests' as const, label: t('messages.requests'), count: requestCount},
					]).map((chip) => (
						<button
							key={chip.id}
							type="button"
							className={b('chip', {active: filter === chip.id})}
							onClick={() => setFilter(chip.id)}
						>
							{chip.label}
							{chip.count > 0 && <span className={b('chip-count')}>{chip.count}</span>}
						</button>
					))}
				</div>

				{filter === 'requests' && <p className={b('requests-note')}>{t('messages.requests_note')}</p>}
				<div className={b('list-body')}>{listBody}</div>
				{/* Said out loud rather than buried in the privacy policy: people should know
				    what the rule is before they type, not after. */}
				<p className={b('privacy-note')}>{t('messages.privacy_note')}</p>
			</div>
			<div ref={threadRef} className={b('thread')}>{threadPane}</div>

			{reportOpen && (
				<div className={b('report-backdrop')} {...reportBackdrop}>
					<div className={b('report')} onClick={(e) => e.stopPropagation()}>
						<h2>{t('messages.report_title')}</h2>
						{/* The one place message text leaves the two participants, so it says so
						    plainly instead of hiding behind "we may review your report". */}
						<p className={b('report-explain')}>
							{t('messages.report_explain', {count: REPORT_SNAPSHOT_SIZE})}
						</p>
						<textarea
							autoFocus
							className={b('report-input')}
							value={reportReason}
							maxLength={500}
							placeholder={t('messages.report_placeholder')}
							onChange={(e) => setReportReason(e.target.value)}
						/>
						<div className={b('report-actions')}>
							<Button gray text={t('messages.cancel')} onClick={() => setReportOpen(false)} />
							<Button
								primary
								disabled={reporting || !reportReason.trim()}
								text={t('messages.report_send')}
								onClick={handleReport}
							/>
						</div>
					</div>
				</div>
			)}

			{reportSent && (
				<div className={b('report-backdrop')} {...reportSentBackdrop}>
					<div className={b('report')} onClick={(e) => e.stopPropagation()}>
						<h2>{t('messages.report_sent_title')}</h2>
						<p className={b('report-explain')}>{t('messages.report_sent_body')}</p>
						<div className={b('report-actions')}>
							<Button primary text={t('messages.done')} onClick={() => setReportSent(false)} />
						</div>
					</div>
				</div>
			)}
		</div>
	);
}

export default function Messages() {
	return (
		<FeatureGuard feature="messaging_enabled" pageNameKey="messages.page_title">
			<MessagesPage />
		</FeatureGuard>
	);
}
