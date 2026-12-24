import {useCallback, useEffect, useRef, useState} from 'react';
import {gqlQueryTyped} from '../../api';
import {
	WcaLiveRoundResultsDocument,
	WcaLiveRoundResultsQuery,
	WcaLiveCompetitionOverviewDocument,
	WcaLiveCompetitionOverviewQuery,
	WcaLiveCompetitorResultsDocument,
	WcaLiveCompetitorResultsQuery,
} from '../../../@types/generated/graphql';
import {socketClient} from '../../../util/socket/socketio';
import {onVisibilityChange} from '../../../util/app-visibility';
import {retryDelayMs} from './fetch-error';
import {peekCached, loadCached, storeCached, isOlderThan, CacheEntry} from '../competition-cache';

export type LiveRoundData = WcaLiveRoundResultsQuery['wcaLiveRoundResults'];
export type LiveOverviewData = WcaLiveCompetitionOverviewQuery['wcaLiveCompetitionOverview'];
export type LiveCompetitorData = WcaLiveCompetitorResultsQuery['wcaLiveCompetitorResults'];

const ROUND_POLL_INTERVAL = 60 * 1000; // Fallback when Socket.IO push is available
const OVERVIEW_CACHE_TTL = 60 * 1000; // 60s — align with server cache
// The overview carries which rounds are live right now; refresh it while the tab
// is open and visible. The server answers from its cache.
const OVERVIEW_REFRESH_MS = 60 * 1000;
const COMPETITOR_CACHE_TTL = 60 * 1000;
// Live data is drawn from the last copy kept on the device (competition-cache)
// whatever its age within this window, and refreshed behind it: switching tabs,
// rounds or competitors, or reopening the app, never shows an empty skeleton for
// something already seen.
const LIVE_SHOWN_MAX_AGE = 3 * 24 * 60 * 60 * 1000;

const overviewKey = (competitionId: string) => `overview:${competitionId}`;
const roundKey = (competitionId: string, liveRoundId: string) => `round:${competitionId}:${liveRoundId}`;
const competitorKey = (competitionId: string, personLiveId: string) => `competitor:${competitionId}:${personLiveId}`;

function shown<T>(entry: CacheEntry<T> | null): CacheEntry<T> | null {
	return entry && !isOlderThan(entry, LIVE_SHOWN_MAX_AGE) ? entry : null;
}

// Silent prefetch — can be called externally, populates cache
export async function prefetchWcaLiveOverview(competitionId: string, withRound = true): Promise<LiveOverviewData | null> {
	if (!competitionId) return null;
	const cached = await loadCached<LiveOverviewData>(overviewKey(competitionId));
	if (cached && !isOlderThan(cached, OVERVIEW_CACHE_TTL)) {
		return cached.data;
	}
	try {
		const res = await gqlQueryTyped(
			WcaLiveCompetitionOverviewDocument,
			{input: {competitionId}},
			{fetchPolicy: 'no-cache'}
		);
		const overview = res?.data?.wcaLiveCompetitionOverview || null;
		if (overview) {
			storeCached(overviewKey(competitionId), overview, 'idb');
			// Also prefetch default round of first event (silent)
			const firstEvent = withRound ? overview.events?.[0] : null;
			if (firstEvent && firstEvent.rounds?.length > 0) {
				const active = firstEvent.rounds.find((r: any) => r.active);
				const finishedRounds = firstEvent.rounds.filter((r: any) => r.finished);
				const defaultRound = active
					|| (finishedRounds.length > 0 ? finishedRounds[finishedRounds.length - 1] : firstEvent.rounds[0]);
				if (defaultRound?.liveRoundId) {
					prefetchWcaLiveRound(competitionId, defaultRound.liveRoundId).catch(() => {});
				}
			}
		}
		return overview;
	} catch {
		return null;
	}
}

export async function prefetchWcaLiveRound(competitionId: string, liveRoundId: string): Promise<void> {
	if (!competitionId || !liveRoundId) return;
	try {
		const res = await gqlQueryTyped(
			WcaLiveRoundResultsDocument,
			{input: {competitionId, liveRoundId}},
			{fetchPolicy: 'no-cache'}
		);
		// Kept, so the round opens with its table already drawn. The result used to
		// be thrown away, which made this prefetch a request for nothing.
		const result = res?.data?.wcaLiveRoundResults || null;
		if (result) storeCached(roundKey(competitionId, liveRoundId), result, 'idb');
	} catch {
		// silent
	}
}

export function useWcaLiveOverview(competitionId: string, enabled: boolean) {
	const [data, setData] = useState<LiveOverviewData | null>(
		() => shown(peekCached<LiveOverviewData>(overviewKey(competitionId)))?.data || null
	);
	const [loading, setLoading] = useState(false);
	const [lastUpdated, setLastUpdated] = useState<number | null>(
		() => shown(peekCached<LiveOverviewData>(overviewKey(competitionId)))?.ts ?? null
	);
	// The last request failed (federation busy, connection dropped). Not the same
	// as "this competition is not on ZKT Live", which is a null answer.
	const [failed, setFailed] = useState(false);
	const overviewReqIdRef = useRef(0);
	const retryRef = useRef<{timer: ReturnType<typeof setTimeout> | null; attempt: number}>({timer: null, attempt: 0});

	const fetchOverview = useCallback((force: boolean = false) => {
		if (!enabled || !competitionId) return;

		const myReqId = ++overviewReqIdRef.current;
		if (!force) {
			const cached = shown(peekCached<LiveOverviewData>(overviewKey(competitionId)));
			if (cached) {
				setData(cached.data);
				setLastUpdated(cached.ts);
				if (!isOlderThan(cached, OVERVIEW_CACHE_TTL)) return;
			} else {
				// Not in memory: draw the copy on the device, if any, while the
				// network answers.
				loadCached<LiveOverviewData>(overviewKey(competitionId)).then((stored) => {
					const usable = shown(stored);
					if (!usable || myReqId !== overviewReqIdRef.current) return;
					setData((prev) => prev || usable.data);
					setLastUpdated((prev) => prev ?? usable.ts);
				});
			}
		}

		setLoading(true);
		gqlQueryTyped(
			WcaLiveCompetitionOverviewDocument,
			{input: {competitionId}},
			{fetchPolicy: 'no-cache'}
		)
			.then((res) => {
				if (myReqId !== overviewReqIdRef.current) return;
				const overview = res?.data?.wcaLiveCompetitionOverview || null;
				if (overview) {
					storeCached(overviewKey(competitionId), overview, 'idb');
					setLastUpdated(Date.now());
				}
				// A null after real data is a hiccup, not the competition leaving
				// ZKT Live: keep what is on screen.
				setData((prev) => overview || prev || null);
				setFailed(false);
				retryRef.current.attempt = 0;
			})
			.catch(() => {
				if (myReqId !== overviewReqIdRef.current) return;
				// Keep whatever is shown and ask again shortly.
				setFailed(true);
				if (retryRef.current.timer) clearTimeout(retryRef.current.timer);
				const delay = retryDelayMs(retryRef.current.attempt);
				retryRef.current.attempt += 1;
				retryRef.current.timer = setTimeout(() => {
					retryRef.current.timer = null;
					fetchOverview(true);
				}, delay);
			})
			.finally(() => {
				if (myReqId === overviewReqIdRef.current) setLoading(false);
			});
	}, [competitionId, enabled]);

	useEffect(() => {
		fetchOverview();
	}, [fetchOverview]);

	useEffect(() => {
		if (!enabled || !competitionId) return;
		const id = setInterval(() => {
			if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
			fetchOverview(true);
		}, OVERVIEW_REFRESH_MS);
		return () => clearInterval(id);
	}, [fetchOverview, enabled, competitionId]);

	useEffect(() => () => {
		if (retryRef.current.timer) clearTimeout(retryRef.current.timer);
	}, []);

	const refresh = useCallback(() => fetchOverview(true), [fetchOverview]);

	return {data, loading, lastUpdated, refresh, failed};
}

/** What the page already knows about the round from the overview. */
export interface LiveRoundInfo {
	activityCode: string;
	active: boolean;
	finished: boolean;
}

interface ShownRound {
	key: string;
	data: LiveRoundData;
	ts: number;
	/** Came from the server while this round was open, not from a kept copy. */
	live: boolean;
}

/**
 * Does a pushed update belong to this round? The server leaves the old round's
 * room a moment after the reader moved on, so an update of it can still arrive.
 * WCA payloads carry the live round id as their code, ZKT ones the activity
 * code; `liveRoundId` settles it where the server sends it (a day-split
 * competition has two rounds with one code).
 */
function isUpdateOf(update: any, liveRoundId: string, activityCode: string | undefined): boolean {
	if (update.liveRoundId) return update.liveRoundId === liveRoundId;
	const code = update.roundActivityCode;
	return !code || !activityCode || code === liveRoundId || code === activityCode;
}

export function useLiveRoundResults(
	competitionId: string,
	liveRoundId: string | null,
	enabled: boolean,
	round?: LiveRoundInfo
) {
	const key = enabled && competitionId && liveRoundId ? roundKey(competitionId, liveRoundId) : null;
	const [entry, setEntry] = useState<ShownRound | null>(null);
	const [loading, setLoading] = useState(false);
	const [lastError, setLastError] = useState<number | null>(null);
	// Raised by every request, every pushed update and every round change: an
	// answer whose number is no longer the latest is older than what is shown.
	const requestIdRef = useRef(0);
	// The round whose first request is out. Until the effect below has run for a
	// round it is still loading, not a round without results.
	const startedKeyRef = useRef<string | null>(null);
	const activityCodeRef = useRef(round?.activityCode);
	activityCodeRef.current = round?.activityCode;

	// The state may still hold the round being left; it never shows under this one.
	const current = entry && entry.key === key ? entry : null;
	const data = current?.data ?? null;
	const lastUpdated = current?.ts ?? null;
	// Running or over: the round's own answer knows it first, the overview runs up
	// to two minutes behind. A kept copy can be older than either, so the overview
	// decides until the server has answered for this round.
	const status = (current?.live ? data : round) || data;
	const isActive = !!status?.active;
	const isFinished = !!status?.finished;

	const take = useCallback((result: LiveRoundData) => {
		if (!key) return;
		const {ts} = storeCached(key, result, 'idb');
		setEntry({key, data: result, ts, live: true});
		setLastError(null);
		setLoading(false);
	}, [key]);

	const request = useCallback(() => {
		if (!key || !liveRoundId) return;
		const myRequestId = ++requestIdRef.current;
		const isLatest = () => myRequestId === requestIdRef.current;

		const ask = async (attempt: number): Promise<void> => {
			const askAgainIn = (ms: number) => setTimeout(() => isLatest() && ask(attempt + 1), ms);
			try {
				const res = await gqlQueryTyped(
					WcaLiveRoundResultsDocument,
					{input: {competitionId, liveRoundId}},
					{fetchPolicy: 'no-cache'}
				);
				if (!isLatest()) return;
				const result = res?.data?.wcaLiveRoundResults || null;
				if (result) take(result);
				else if (attempt < 2) askAgainIn(800 * Math.pow(2, attempt));
				else setLoading(false);
			} catch {
				if (!isLatest()) return;
				if (attempt < 1) {
					askAgainIn(1000);
					return;
				}
				setLastError(Date.now());
				setLoading(false);
			}
		};
		ask(0);
	}, [competitionId, liveRoundId, key, take]);

	useEffect(() => {
		setLastError(null);
		if (!key || !liveRoundId) {
			setLoading(false);
			return;
		}

		// The round's last table is drawn at once (memory, else the device), the
		// fresh one replaces it. An empty skeleton on every round switch made the
		// results feel slow even when the server answered quickly.
		let left = false;
		// Back on a round whose table was never replaced: only a copy by now.
		setEntry((prev) => (prev?.key === key && prev.live ? {...prev, live: false} : prev));
		const drawCopy = (copy: CacheEntry<LiveRoundData> | null) => {
			const usable = shown(copy);
			if (!usable || left) return;
			setEntry((prev) => (prev?.key === key ? prev : {key, data: usable.data, ts: usable.ts, live: false}));
		};
		const memory = peekCached<LiveRoundData>(key);
		if (memory) drawCopy(memory);
		else loadCached<LiveRoundData>(key).then(drawCopy);

		setLoading(true);
		startedKeyRef.current = key;
		request();

		// Real-time updates pushed by the server. It forgets the subscription when
		// the connection drops (the app in the background, the network gone), and
		// what was pushed meanwhile is lost: every new connection subscribes again
		// and asks for the newest result.
		const socket = socketClient();
		const subscribe = () => socket.emit('wca-live:subscribe', {competitionId, liveRoundId});
		const onConnect = () => {
			subscribe();
			request();
		};
		const onUpdate = (update: LiveRoundData) => {
			if (!update || !isUpdateOf(update, liveRoundId, activityCodeRef.current)) return;
			requestIdRef.current += 1;
			take(update);
		};
		if (socket.connected) subscribe();
		socket.on('connect', onConnect);
		socket.on('wca-live:round-update', onUpdate);
		// The phone may have slept through the pushes without the connection
		// closing, and the poll below is up to a minute away.
		const stopWatching = onVisibilityChange((visible) => {
			if (visible) request();
		});

		return () => {
			left = true;
			requestIdRef.current += 1;
			stopWatching();
			socket.off('connect', onConnect);
			socket.off('wca-live:round-update', onUpdate);
			if (socket.connected) socket.emit('wca-live:unsubscribe', {liveRoundId});
		};
	}, [competitionId, liveRoundId, key, request, take]);

	// The overview noticed the round open or finish before this table did. Not
	// while a request is out: its answer is newer than the overview.
	const known = data && !loading ? `${!!data.active}:${!!data.finished}` : null;
	const announced = round ? `${round.active}:${round.finished}` : null;
	const knownRef = useRef(known);
	knownRef.current = known;
	useEffect(() => {
		if (announced && knownRef.current && announced !== knownRef.current) request();
	}, [announced, request]);

	// Fallback for a client the pushes do not reach: only while the round runs and
	// somebody is looking.
	const running = !isFinished && !!(isActive || round?.active);
	useEffect(() => {
		if (!key || !running) return;
		const id = setInterval(() => {
			if (typeof document !== 'undefined' && document.hidden) return;
			request();
		}, ROUND_POLL_INTERVAL);
		return () => clearInterval(id);
	}, [key, running, request]);

	const refresh = useCallback(() => {
		if (!key) return;
		setLoading(true);
		request();
	}, [key, request]);

	return {
		data,
		loading: loading || (!!key && startedKeyRef.current !== key),
		lastUpdated,
		lastError,
		refresh,
		isLive: !!data,
		isActive,
		isFinished,
	};
}

// --- Competitor Live Results (in-app competitor result display) ---

export function useCompetitorLiveResults(
	competitionId: string,
	personLiveId: string | null,
	enabled: boolean
) {
	const cacheKey = competitorKey(competitionId, personLiveId || '');
	const [data, setData] = useState<LiveCompetitorData | null>(() => {
		if (!enabled || !personLiveId) return null;
		return shown(peekCached<LiveCompetitorData>(cacheKey))?.data || null;
	});
	const [loading, setLoading] = useState(enabled && !!personLiveId);
	const [lastUpdated, setLastUpdated] = useState<number | null>(
		() => shown(peekCached<LiveCompetitorData>(cacheKey))?.ts ?? null
	);
	const [lastError, setLastError] = useState<number | null>(null);
	const requestIdRef = useRef(0);

	const doFetch = useCallback(async (myRequestId: number, retry: number = 0): Promise<void> => {
		if (!competitionId || !personLiveId) return;
		try {
			const res = await gqlQueryTyped(
				WcaLiveCompetitorResultsDocument,
				{input: {competitionId, personLiveId}},
				{fetchPolicy: 'no-cache'}
			);
			if (myRequestId !== requestIdRef.current) return;

			const result = res?.data?.wcaLiveCompetitorResults || null;

			if (!result && retry < 1) {
				setTimeout(() => doFetch(myRequestId, retry + 1), 800);
				return;
			}

			if (result) {
				storeCached(cacheKey, result, 'idb');
				setData(result);
				setLastUpdated(Date.now());
				setLastError(null);
			}
			setLoading(false);
		} catch {
			if (myRequestId !== requestIdRef.current) return;
			if (retry < 1) {
				setTimeout(() => doFetch(myRequestId, retry + 1), 1000);
				return;
			}
			setLastError(Date.now());
			setLoading(false);
		}
	}, [competitionId, personLiveId, cacheKey]);

	useEffect(() => {
		if (!enabled || !competitionId || !personLiveId) {
			setLoading(false);
			return;
		}

		const myRequestId = ++requestIdRef.current;
		const cached = shown(peekCached<LiveCompetitorData>(cacheKey));
		if (cached) {
			setData(cached.data);
			setLastUpdated(cached.ts);
			if (!isOlderThan(cached, COMPETITOR_CACHE_TTL)) {
				setLoading(false);
				return;
			}
		} else {
			loadCached<LiveCompetitorData>(cacheKey).then((stored) => {
				const usable = shown(stored);
				if (!usable || myRequestId !== requestIdRef.current) return;
				setData((prev) => prev || usable.data);
				setLastUpdated((prev) => prev ?? usable.ts);
			});
		}
		setLoading(true);
		doFetch(myRequestId);
	}, [competitionId, personLiveId, enabled, cacheKey, doFetch]);

	const refresh = useCallback(() => {
		if (!enabled || !competitionId || !personLiveId) return;
		const myRequestId = ++requestIdRef.current;
		setLoading(true);
		doFetch(myRequestId);
	}, [enabled, competitionId, personLiveId, cacheKey, doFetch]);

	// Back in the app after a while: the results moved on while it was away.
	useEffect(() => onVisibilityChange((visible) => {
		if (visible && isOlderThan(peekCached(cacheKey), COMPETITOR_CACHE_TTL)) refresh();
	}), [cacheKey, refresh]);

	return {data, loading, lastUpdated, lastError, refresh};
}
