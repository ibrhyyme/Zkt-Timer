// Network side of WCA's own live results (see WcaV1LiveAdapter for the shapes
// and the id scheme). Every function here answers in the WCA Live shapes that
// WcaLiveService already returns for the classic source.

import axios from 'axios';
import {
	createRedisKey,
	getKeyTTLFromRedis,
	getValueFromRedis,
	RedisNamespace,
	setKeyInRedis,
} from './redis';
import {logger} from './logger';
import {readPageWcif, redisStore} from './wca_page_cache';
import {
	createBackoff,
	createRefusalReport,
	createRequestBudget,
	createResilientCache,
	FetchPriority,
	isRefusal,
} from './zkt_federation_cache';
import type {CompetitionRecords, LiveRoundState, WcaLiveData, WcaLiveRoundData, WcaLiveRecordEntry} from './WcaLiveService';
import {
	isValidRoundWcifId,
	isValidWcaCompetitionId,
	parseRoundCode,
	parseV1CompId,
	parseV1PersonId,
	parseV1RoundId,
	v1CompId,
	v1Competitors,
	v1LastRoundByEvent,
	v1LinkedRoundsToWcaLiveResults,
	v1OverviewEvents,
	v1Podiums,
	v1RecordsFromRounds,
	v1RegistrationToCompetitorResults,
	v1RoundId,
	v1RoundMap,
	v1RoundToWcaLiveResults,
	v1RoundsForDisplay,
	v1RoundsWithResults,
	v1Schedule,
} from './WcaV1LiveAdapter';

const V1_BASE = 'https://www.worldcubeassociation.org/api/v1/competitions';

// Parallel round reads per competition.
const ROUND_FETCH_CONCURRENCY = 8;

// --- The one door to the live API ----------------------------------------------
//
// WCA allows 60 requests a minute per IP here (ApiRateLimiting in WCA's own
// source, link in the wca-competitions skill), then answers 429 without saying when to come back. Every viewer, the
// socket poller and the crons share this server's IP, so all of them go through
// here: one request at a time per key and the last good answer when WCA will not
// give a new one. An open screen (high) comes before the poller and the
// notifications (normal). The record radar and the archive (low) have a share of
// their own: on what the others leave over they never got a turn on a busy
// Saturday, and they can never take more than it either.

const CAPS: Record<FetchPriority, number> = {high: 39, normal: 34, low: 0};
const LOW_CAPS: Record<FetchPriority, number> = {high: 0, normal: 0, low: 19};

// Set by a 429. In Redis, so a second server (or the next one after a deploy)
// waits as well; the budget itself is counted per server.
const PAUSE_KEY = createRedisKey(RedisNamespace.WCA_WCIF, 'v1pause');
const PAUSE_S = 30;

const backoff = createBackoff();
const report = createRefusalReport('wca');
const cache = createResilientCache({store: redisStore, backoff, report, budget: createRequestBudget(CAPS)});
const lowCache = createResilientCache({store: redisStore, backoff, report, budget: createRequestBudget(LOW_CAPS)});
const cacheFor = (priority: FetchPriority) => (priority === 'low' ? lowCache : cache);

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
// How long an answer stays as a fallback. What only the radar reads (most
// rounds, some 80 KB each) goes sooner.
const KEEP_S = 24 * 60 * 60;
const KEEP_LOW_S = 2 * 60 * 60;

/** Null: this competition is not scored here (403) or does not exist (404). */
async function getJson(path: string): Promise<any | null> {
	const pausedS = await getKeyTTLFromRedis(PAUSE_KEY);
	if (pausedS > 0) throw Object.assign(new Error('WCA live API paused'), {status: 429, retryAfterS: pausedS});
	try {
		return (await axios.get(`${V1_BASE}/${path}`, {timeout: 8000})).data;
	} catch (err: any) {
		const status = err?.response?.status;
		if (status === 403 || status === 404) return null;
		const retryAfterS = Number(err?.response?.headers?.['retry-after']) || PAUSE_S;
		if (status === 429) await setKeyInRedis(PAUSE_KEY, '1', retryAfterS).catch(() => {});
		throw Object.assign(new Error(err?.message), {status, retryAfterS, code: err?.code});
	}
}

const redisKey = (name: string) => createRedisKey(RedisNamespace.WCA_WCIF, `gate:${name}`).key;

/** A round everyone has finished; it changes only when a delegate corrects something. */
const isComplete = (round: any): boolean =>
	round.state === 'locked' || (round.state === 'open' && round.completed_competitors >= round.total_competitors);

/**
 * The competition's live rounds, or null when it is not scored on WCA's own
 * system. The only source of a round's state, and it says how many competitors
 * are done, so it also tells which rounds are worth reading.
 */
function getRounds(
	competitionId: string,
	{priority = 'normal', mode = 'refresh'}: ReadOptions = {}
): Promise<any[] | null> {
	return cacheFor(priority).read(
		redisKey(`rounds:${competitionId}`),
		async () => {
			const data = await getJson(`${encodeURIComponent(competitionId)}/live/rounds`);
			return data && (Array.isArray(data.rounds) ? data.rounds : []);
		},
		{
			freshMs: (rounds) => {
				if (!rounds) return HOUR;
				if (priority === 'high') return 30 * SECOND;
				// Just under the notification cron's minute.
				if (priority === 'normal') return 55 * SECOND;
				// Between rounds, before the first one and after the last there is no record to find.
				return rounds.some((r: any) => r.state === 'open' && !isComplete(r)) ? 2 * MINUTE : 10 * MINUTE;
			},
			mode,
			priority,
			keepSeconds: KEEP_S,
		}
	);
}

interface ReadOptions {
	priority?: FetchPriority;
	mode?: 'refresh' | 'require';
}

/** A round's results together with what the rounds list said when they were read. */
interface RoundSnapshot {
	info: any;
	payload: any;
}

const versionOf = (round: any): string =>
	`${round?.state}:${round?.completed_competitors ?? ''}:${round?.total_competitors ?? ''}`;

/**
 * One round's results. With `maxAgeMs` no older than that, for an open table.
 * Without it the rounds list decides: as long as it says nothing moved, the
 * results already read are the current ones.
 */
function readRound(
	competitionId: string,
	info: any,
	{maxAgeMs, priority = 'normal', mode = 'refresh'}: ReadOptions & {maxAgeMs?: number} = {}
): Promise<RoundSnapshot> {
	return cacheFor(priority).read<RoundSnapshot>(
		redisKey(`round:${competitionId}:${info.id}`),
		async () => ({
			info,
			payload: await getJson(`${encodeURIComponent(competitionId)}/live/rounds/${encodeURIComponent(info.id)}`),
		}),
		{
			freshMs: (saved: RoundSnapshot) => {
				if (maxAgeMs !== undefined) return maxAgeMs;
				if (versionOf(saved.info) !== versionOf(info)) return 0;
				return isComplete(info) ? 3 * HOUR : 15 * MINUTE;
			},
			mode,
			priority,
			keepSeconds: priority === 'low' ? KEEP_LOW_S : KEEP_S,
		}
	);
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await fn(items[i]);
		}
	};
	await Promise.all(Array.from({length: Math.min(limit, items.length)}, worker));
	return out;
}

/** Rounds somebody has finished a card in. */
const roundsUnderway = (rounds: any[]): any[] =>
	v1RoundsWithResults(rounds).filter((r) => r.state === 'locked' || r.completed_competitors !== 0);

/** Payloads of every round that has results. A round that fails to load is left out, not fatal. */
async function getRoundPayloads(competitionId: string, rounds: any[]): Promise<any[]> {
	const payloads = await mapWithConcurrency(roundsUnderway(rounds), ROUND_FETCH_CONCURRENCY, (round) =>
		readRound(competitionId, round).then(
			(snapshot) => snapshot.payload,
			(err: any) => {
				if (!isRefusal(err)) {
					logger.warn('[WcaV1Live] round payload failed', {competitionId, roundId: round.id, error: err?.message});
				}
				return null;
			}
		)
	);
	return payloads.filter(Boolean);
}

/**
 * Live structure of a competition scored on WCA's own system, or null when it
 * is not (the caller then tries the classic WCA Live app). Any other failure
 * throws, so a passing outage is never cached as "no live results".
 */
export async function fetchV1LiveData(competitionId: string): Promise<WcaLiveData | null> {
	if (!isValidWcaCompetitionId(competitionId)) return null;
	const rounds = await getRounds(competitionId);
	if (!rounds || rounds.length === 0) return null;

	// Without the WCIF the tab still works; only the competitor → results link
	// has nothing to match on.
	const wcif = await readPageWcif(competitionId);
	return {
		compId: v1CompId(competitionId),
		competitors: v1Competitors(competitionId, wcif),
		roundMap: v1RoundMap(competitionId, rounds),
	};
}

export async function fetchV1RoundStates(liveCompId: string): Promise<Record<string, LiveRoundState> | null> {
	const competitionId = parseV1CompId(liveCompId);
	const rounds = competitionId ? await getRounds(competitionId) : null;
	if (!rounds) return null;
	const started = new Set(roundsUnderway(rounds));
	return Object.fromEntries(
		rounds.map((r: any) => [v1RoundId(competitionId, r.id), {started: started.has(r), finished: r.state === 'locked'}])
	);
}

export async function fetchV1RoundResults(
	liveRoundId: string,
	priority: FetchPriority = 'normal'
): Promise<WcaLiveRoundData | null> {
	const id = parseV1RoundId(liveRoundId);
	if (!id) return null;
	const rounds = (await getRounds(id.competitionId, {priority})) || [];
	const info = rounds.find((r: any) => r.id === id.roundWcifId) || {id: id.roundWcifId};
	const saved = await readRound(id.competitionId, info, {priority});
	if (!saved.payload) return null;
	const code = parseRoundCode(id.roundWcifId)!;
	const isFinal = v1LastRoundByEvent(rounds).get(code.eventId) === code.number;
	// The state these results were read under, not the current one: a round that
	// locked since is not finished here until its final results are.
	return v1RoundToWcaLiveResults(id.competitionId, saved.payload, saved.info, isFinal);
}

/**
 * One round as the results screen shows it: a dual round comes back merged with
 * the round it is linked to, the way WCA's own page shows it. Everything that
 * reacts to a single round (notifications, archives, follows) keeps reading
 * fetchV1RoundResults, which never merges.
 */
export async function fetchV1RoundView(
	liveRoundId: string,
	{maxAgeMs = 10 * SECOND, priority = 'high'}: {maxAgeMs?: number; priority?: FetchPriority} = {}
): Promise<any | null> {
	const id = parseV1RoundId(liveRoundId);
	if (!id) return null;
	const [rawRounds, wcif] = await Promise.all([
		getRounds(id.competitionId, {priority}),
		readPageWcif(id.competitionId),
	]);
	const payloadOf = async (roundId: string) => {
		const listed = (rawRounds || []).find((r: any) => r.id === roundId) || {id: roundId};
		return (await readRound(id.competitionId, listed, {maxAgeMs, priority})).payload;
	};
	const payload = await payloadOf(id.roundWcifId);
	if (!payload) return null;
	const rounds = v1RoundsForDisplay(rawRounds || [], wcif);
	const info = (rounds || []).find((r: any) => r.id === id.roundWcifId);
	const code = parseRoundCode(id.roundWcifId)!;
	const isFinal = v1LastRoundByEvent(rounds || []).get(code.eventId) === code.number;

	// The linked ids come from WCA but still end up in a request path.
	const linked: string[] = (payload.linked_round_ids || []).filter(
		(rid: string) => rid !== id.roundWcifId && isValidRoundWcifId(rid)
	);
	if (linked.length === 0) return v1RoundToWcaLiveResults(id.competitionId, payload, info, isFinal);

	const others = await Promise.all(linked.map(payloadOf));
	return v1LinkedRoundsToWcaLiveResults(id.competitionId, [payload, ...others.filter(Boolean)], info, isFinal);
}

export async function fetchV1Overview(liveCompId: string): Promise<any | null> {
	const competitionId = parseV1CompId(liveCompId);
	if (!competitionId) return null;
	const rounds = await getRounds(competitionId, {priority: 'high'});
	if (!rounds || rounds.length === 0) return null;

	const [wcif, payloads] = await Promise.all([
		readPageWcif(competitionId),
		getRoundPayloads(competitionId, rounds),
	]);
	const shown = v1RoundsForDisplay(rounds, wcif);
	return {
		compId: liveCompId,
		name: wcif?.name || competitionId,
		events: v1OverviewEvents(competitionId, shown, wcif),
		schedule: v1Schedule(wcif),
		records: v1RecordsFromRounds(payloads),
		podiums: v1Podiums(shown, payloads),
	};
}

export async function fetchV1CompetitorResults(personLiveId: string): Promise<any | null> {
	const id = parseV1PersonId(personLiveId);
	if (!id) return null;
	const [rounds, registration] = await Promise.all([
		getRounds(id.competitionId, {priority: 'high'}),
		cache.read<any>(
			redisKey(`registration:${id.competitionId}:${id.registrationId}`),
			() => getJson(`${encodeURIComponent(id.competitionId)}/live/registrations/${id.registrationId}`),
			{freshMs: 30 * SECOND, mode: 'refresh', priority: 'high', keepSeconds: KEEP_S}
		),
	]);
	if (!registration) return null;
	return v1RegistrationToCompetitorResults(registration, rounds || []);
}

/**
 * Records set at a competition, for the radar. Reads only the rounds that moved
 * since the last look and remembers what the others held. Throws when the
 * request budget is spent, so the caller can wait and go on where it stopped.
 */
export async function fetchV1Records(liveCompId: string): Promise<CompetitionRecords> {
	const competitionId = parseV1CompId(liveCompId);
	if (!competitionId) return {records: [], complete: true};
	const low: ReadOptions = {priority: 'low', mode: 'require'};
	const rounds = await getRounds(competitionId, low);

	const records: WcaLiveRecordEntry[] = [];
	let complete = true;
	for (const round of roundsUnderway(rounds || [])) {
		const key = {key: redisKey(`records:${competitionId}:${round.id}`)};
		const known = JSON.parse((await getValueFromRedis(key)) || 'null');
		const trustMs = isComplete(round) ? 3 * HOUR : 15 * MINUTE;
		if (known?.version === versionOf(round) && Date.now() - known.at < trustMs) {
			records.push(...known.records);
			continue;
		}
		try {
			const {info, payload} = await readRound(competitionId, round, low);
			const found = v1RecordsFromRounds(payload ? [payload] : []);
			await setKeyInRedis(key, JSON.stringify({version: versionOf(info), at: Date.now(), records: found}), KEEP_S);
			records.push(...found);
		} catch (err: any) {
			if (isRefusal(err)) throw err;
			// One round WCA fails to serve must not hide the others' records.
			logger.warn('[WcaV1Live] round records failed', {competitionId, roundId: round.id, error: err?.message});
			if (known) records.push(...known.records);
			else complete = false;
		}
	}
	return {records, complete};
}
