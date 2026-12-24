import {getPrisma} from '../database';
import {fetchLiveRoundView, toZktRoundView} from './WcaLiveService';
import {isCompetitionFinished} from './CompetitionArchiveService';
import {createRedisKey, RedisNamespace, setKeyInRedis} from './redis';
import {logger} from './logger';
import {ZktFederationService} from './ZktFederationService';
import {isRefusal} from './zkt_federation_cache';
import {isWcaV1Id} from './WcaV1LiveAdapter';
import {isZktCompetitionId, zktSlugOf} from './ZktWcaAdapter';

const POLL_INTERVAL_MS = 7000;
// A finished round still changes: a delegate reopens it or corrects a time.
// While its competition runs, whoever is looking at it hears about that within
// a minute or so.
const FINISHED_POLL_INTERVAL_MS = 60 * 1000;
// What a poll stores is replaced by the next poll that sees a change.
const LIVE_ROUND_CACHE_TTL = 60;

// A viewer looks at one round at a time; the rest is room for quick switching.
const MAX_ROUNDS_PER_SOCKET = 20;

// Both ids come from the client and end up in a request to the source.
const COMPETITION_ID = /^[\w-]{1,120}$/;
const ROUND_ID = /^[\w:-]{1,160}$/;

interface RoundSubscription {
	competitionId: string;
	liveRoundId: string;
	sockets: Set<string>;
	intervalId: ReturnType<typeof setInterval>;
	lastHash: string;
	lastPollAt: number;
	finished: boolean;
	polling: boolean;
}

// Keyed by competition and round together: a subscription that pairs a round
// with the wrong competition must not decide where everyone else's is read from.
const subscriptions = new Map<string, RoundSubscription>();
const subscriptionKey = (competitionId: string, liveRoundId: string) => `${competitionId}|${liveRoundId}`;

let _getIO: (() => any) | null = null;

export function setPollerIOGetter(fn: () => any) {
	_getIO = fn;
}

/**
 * Read one round in the shape the client expects. A ZKT competition's rounds
 * live on the federation, not on WCA Live — polling WCA Live with a federation
 * round id just returns nothing, which is why ZKT rounds never pushed and fell
 * back to the client's 60s poll. Both branches come back as WcaLiveRoundResults
 * so the emit path below stays identical.
 */
async function fetchRoundData(liveRoundId: string, competitionId: string): Promise<any | null> {
	if (isZktCompetitionId(competitionId)) {
		// Fresh for just under one poll interval, so each tick asks for a new
		// value unless a resolver read already fetched one moments ago.
		const raw = await ZktFederationService.fetchRoundResultsFresh(
			zktSlugOf(competitionId),
			liveRoundId,
			POLL_INTERVAL_MS - 1000
		);
		return raw ? toZktRoundView(competitionId, raw) : null;
	}
	// WCA's own system allows 60 requests a minute for the whole server. The
	// poller takes about half: one round is read on every tick, and with more of
	// them open each waits a little longer.
	const watched = [...subscriptions.values()].filter((s) => isWcaV1Id(s.liveRoundId) && !s.finished).length;
	return fetchLiveRoundView(liveRoundId, {
		maxAgeMs: Math.max(POLL_INTERVAL_MS - 1000, watched * 2000),
		priority: 'normal',
	});
}

/**
 * Whether the competition is over, by our own archive: opening the page of a
 * finished competition puts it there, so no row means it is still on (or was
 * never opened through the page). Costs no request to the source.
 */
async function isCompetitionOver(competitionId: string): Promise<boolean> {
	const archive = await getPrisma().archivedWcaCompetition.findUnique({
		where: {id: competitionId},
		select: {end_date: true},
	});
	return !!archive && isCompetitionFinished(archive);
}

async function publish({competitionId, liveRoundId, sockets}: RoundSubscription, data: any) {
	// The ZKT branch read through the federation cache key its resolver
	// reads, so that key is already current; only the WCA branch needs
	// this write.
	if (!isZktCompetitionId(competitionId)) {
		const cacheKey = createRedisKey(RedisNamespace.WCA_WCIF, `liveround:${competitionId}:${liveRoundId}`);
		try {
			await setKeyInRedis(cacheKey, JSON.stringify(data), LIVE_ROUND_CACHE_TTL);
		} catch {}
	}
	if (_getIO && sockets.size > 0) {
		// A competition split over days has two rounds with the same activity
		// code; liveRoundId tells the client which one this is.
		_getIO().to([...sockets]).emit('wca-live:round-update', {...data, liveRoundId});
	}
}

async function pollRound(key: string) {
	const sub = subscriptions.get(key);
	// A source slower than the interval must not collect a queue of the same question.
	if (!sub || sub.polling) return;
	// Half an interval of slack: timers do not fire on the exact millisecond.
	if (sub.finished && Date.now() - sub.lastPollAt < FINISHED_POLL_INTERVAL_MS - POLL_INTERVAL_MS / 2) return;

	const {competitionId, liveRoundId} = sub;
	const firstPoll = sub.lastPollAt === 0;
	sub.polling = true;
	sub.lastPollAt = Date.now();
	try {
		const data = await fetchRoundData(liveRoundId, competitionId);
		// The last viewer may have left while the source was answering. No answer
		// is not an update either: the viewers keep the table they have.
		if (!data || subscriptions.get(key) !== sub) return;
		sub.finished = !!data.finished;

		// The judges' unchecked times change between official results, and a round
		// opens or finishes without any result changing: all of it is an update.
		const newHash = JSON.stringify([data.active, data.finished, data.results, data.liveEntries ?? null]);
		if (newHash !== sub.lastHash) {
			sub.lastHash = newHash;
			await publish(sub, data);
		}

		// Nothing changes in a competition of the past: one answer is enough,
		// however long the page stays open.
		if ((firstPoll || sub.finished) && (await isCompetitionOver(competitionId)) && subscriptions.get(key) === sub) {
			stopPolling(key, sub);
		}
	} catch (err: any) {
		if (!isRefusal(err)) logger.warn('[WcaLivePoller] poll failed', {liveRoundId, competitionId, error: err?.message});
	} finally {
		sub.polling = false;
	}
}

export function subscribeRound(socketId: string, competitionId: string, liveRoundId: string) {
	if (typeof competitionId !== 'string' || !COMPETITION_ID.test(competitionId)) return;
	if (typeof liveRoundId !== 'string' || !ROUND_ID.test(liveRoundId)) return;

	const key = subscriptionKey(competitionId, liveRoundId);
	let sub = subscriptions.get(key);
	if (sub?.sockets.has(socketId)) return;

	let watched = 0;
	for (const other of subscriptions.values()) if (other.sockets.has(socketId)) watched++;
	if (watched >= MAX_ROUNDS_PER_SOCKET) return;

	if (!sub) {
		sub = {
			competitionId,
			liveRoundId,
			sockets: new Set(),
			intervalId: setInterval(() => pollRound(key), POLL_INTERVAL_MS),
			lastHash: '',
			lastPollAt: 0,
			finished: false,
			polling: false,
		};
		subscriptions.set(key, sub);
	}
	sub.sockets.add(socketId);
}

function stopPolling(key: string, sub: RoundSubscription) {
	clearInterval(sub.intervalId);
	subscriptions.delete(key);
}

function leave(key: string, sub: RoundSubscription, socketId: string) {
	if (sub.sockets.delete(socketId) && sub.sockets.size === 0) stopPolling(key, sub);
}

/** The client names only the round when it leaves. */
export function unsubscribeRound(socketId: string, liveRoundId: string) {
	for (const [key, sub] of subscriptions) {
		if (sub.liveRoundId === liveRoundId) leave(key, sub, socketId);
	}
}

export function unsubscribeAllRounds(socketId: string) {
	for (const [key, sub] of subscriptions) leave(key, sub, socketId);
}

/**
 * The live round events of one connection. Attached before the connection's user
 * is known: the client subscribes the moment it connects, and an event nobody
 * listens to yet is lost. `identified` settles (never rejects) once
 * client.data.userId is set or the connection turned out to be anonymous. Every
 * event waits for it, so they keep the order they were sent in.
 */
export function listenForWcaLiveEvents(client: any, identified: Promise<unknown>) {
	client.on('wca-live:subscribe', async (payload: any) => {
		await identified;
		// The connection may have closed meanwhile; its cleanup already ran.
		if (!client.connected || !client.data.userId) return;
		subscribeRound(client.id, payload?.competitionId, payload?.liveRoundId);
	});

	client.on('wca-live:unsubscribe', async (payload: any) => {
		await identified;
		unsubscribeRound(client.id, payload?.liveRoundId);
	});

	client.on('disconnect', () => unsubscribeAllRounds(client.id));
}
