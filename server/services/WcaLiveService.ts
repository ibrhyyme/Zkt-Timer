import {fetchDataFromCache, createRedisKey, RedisNamespace} from './redis';
import {logger} from './logger';
import {ZktFederationService} from './ZktFederationService';
import {isZktCompetitionId, zktSlugOf, zktRoundToWcaLiveResults, zktRecordsToRecordEntries} from './ZktWcaAdapter';
import {isWcaV1Id} from './WcaV1LiveAdapter';
import {isRefusal, type FetchPriority} from './zkt_federation_cache';
import {fetchV1LiveData, fetchV1RoundResults, fetchV1RoundStates, fetchV1RoundView, fetchV1Records} from './WcaV1LiveService';

const WCA_LIVE_ENDPOINT = process.env.WCA_LIVE_API_URL || 'https://live.worldcubeassociation.org/api';
const WCA_LIVE_CACHE_TTL = 60 * 60; // 1 saat
const CLASSIC_LIST_TTL = 10 * 60;
// Shorter than the WCA one: a ZKT competition's rounds are created/edited during
// the event itself, so a stale hour-long map would hide rounds from the cron.
const ZKT_LIVE_DATA_CACHE_TTL = 2 * 60;

export interface WcaLiveData {
	compId: string;
	/** `personKey` (ZKT): the id the result rows carry, where `liveId` is the registration number. */
	competitors: {wcaId: string | null; liveId: string; name: string; personKey?: string}[];
	roundMap: {activityCode: string; liveRoundId: string}[];
}

export interface WcaLiveRoundResult {
	ranking?: number;
	best: number;
	average: number;
	attempts: {result: number}[];
	personName: string;
	personWcaId?: string;
	personCountryIso2?: string;
	personLiveId: string;
	singleRecordTag?: string;
	averageRecordTag?: string;
	advancing: boolean;
	advancingQuestionable: boolean;
}

export interface WcaLiveRoundData {
	roundActivityCode: string;
	roundName: string;
	active: boolean;
	finished: boolean;
	numberOfAttempts: number;
	sortBy: string;
	results: WcaLiveRoundResult[];
}

export async function getWcaLiveData(competitionId: string): Promise<WcaLiveData | null> {
	// A ZKT competition has no WCA Live counterpart — its rounds and competitors
	// live on the federation. Resolving it here (rather than at each call site)
	// is what makes the notification cron and the follow backfill work for ZKT
	// competitions too; both reach live data exclusively through this function.
	if (isZktCompetitionId(competitionId)) {
		return fetchDataFromCache(
			createRedisKey(RedisNamespace.ZKT_FED_DETAIL, `livedata:${competitionId}`),
			() => fetchZktLiveData(competitionId),
			ZKT_LIVE_DATA_CACHE_TTL
		);
	}

	return fetchDataFromCache(
		createRedisKey(RedisNamespace.WCA_WCIF, `live:${competitionId}`),
		() => fetchWcaLiveData(competitionId),
		WCA_LIVE_CACHE_TTL
	);
}

/**
 * ZKT counterpart of fetchWcaLiveData: the federation competition detail already
 * carries every round (with its federation round id) and every approved
 * competitor, so one request covers both halves.
 *
 * `liveId` is the competition-local registration number, matching what the ZKT
 * WCIF uses as registrantId — that is the id the competitor live-results lookup
 * is keyed on.
 */
async function fetchZktLiveData(competitionId: string): Promise<WcaLiveData | null> {
	const detail: any = await ZktFederationService.fetchCompetitionDetail(zktSlugOf(competitionId));
	if (!detail) return null;

	const roundMap: {activityCode: string; liveRoundId: string}[] = [];
	for (const ev of detail.events || []) {
		for (const round of ev.rounds || []) {
			roundMap.push({
				activityCode: `${ev.eventId}-r${round.roundNumber}`,
				liveRoundId: String(round.roundId),
			});
		}
	}

	return {
		compId: competitionId,
		competitors: (detail.competitors || []).map((c: any) => ({
			wcaId: c.wcaId || null,
			liveId: String(c.registrationNumber ?? ''),
			personKey: String(c.id ?? ''),
			name: c.name || '',
		})),
		roundMap,
	};
}

/**
 * A ZKT round as the app shows it, each row carrying its registration number.
 * The numbers come from the cached competition data, so a round costs the site
 * no request of its own. Without them the round is still shown.
 */
export async function toZktRoundView(competitionId: string, raw: any): Promise<any> {
	const registrantIds = new Map<string, number>();
	try {
		for (const c of (await getWcaLiveData(competitionId))?.competitors ?? []) {
			if (c.personKey && c.liveId) registrantIds.set(c.personKey, Number(c.liveId));
		}
	} catch (err: any) {
		if (!isRefusal(err)) logger.warn('[WcaLive] registration numbers unavailable', {competitionId, error: err?.message});
	}
	return zktRoundToWcaLiveResults(raw, registrantIds);
}

/**
 * WCA is moving every competition from the separate WCA Live app onto the live
 * results built into its own website, so that system is asked first. It turns
 * away competitions scored anywhere else, which then go to the classic app.
 *
 * A failure of the new system that is not such a refusal only counts once the
 * classic app has no record of the competition either: thrown rather than
 * returned as null, it is not cached as "no live results" for the next hour.
 */
async function fetchWcaLiveData(competitionId: string): Promise<WcaLiveData | null> {
	let v1Error: unknown = null;
	try {
		const v1 = await fetchV1LiveData(competitionId);
		if (v1) return v1;
	} catch (err) {
		v1Error = err;
	}

	const classic = await fetchClassicWcaLiveData(competitionId);
	if (classic) return classic;
	if (v1Error) throw v1Error;
	return null;
}

async function fetchClassicWcaLiveData(competitionId: string): Promise<WcaLiveData | null> {
	const axios = (await import('axios')).default;

	// Every competition of the classic app in one answer, asked again for each
	// competition that is not in it.
	const allComps = await fetchDataFromCache<any[]>(
		createRedisKey(RedisNamespace.WCA_WCIF, 'classic_competitions'),
		async () => {
			const listRes = await axios.post(WCA_LIVE_ENDPOINT, {
				query: `{ competitions { id wcaId } }`,
			}, {timeout: 5000});
			if (!listRes.data?.data?.competitions) throw new Error('WCA Live returned no competition list');
			return listRes.data.data.competitions;
		},
		CLASSIC_LIST_TTL
	);
	const liveComp = allComps.find((c: any) => c.wcaId === competitionId);

	if (!liveComp?.id) return null;

	const compRes = await axios.post(WCA_LIVE_ENDPOINT, {
		query: `{ competition(id: "${liveComp.id}") {
			id
			competitors { id wcaId name }
			competitionEvents { event { id } rounds { id number } }
		} }`,
	}, {timeout: 5000});

	const comp = compRes.data?.data?.competition;
	if (!comp) return null;

	const roundMap: {activityCode: string; liveRoundId: string}[] = [];
	for (const ce of comp.competitionEvents || []) {
		for (const round of ce.rounds || []) {
			roundMap.push({
				activityCode: `${ce.event.id}-r${round.number}`,
				liveRoundId: String(round.id),
			});
		}
	}

	return {
		compId: String(comp.id),
		competitors: (comp.competitors || [])
			.map((c: any) => ({wcaId: c.wcaId || null, liveId: String(c.id), name: c.name || ''})),
		roundMap,
	};
}

export interface LiveRoundState {
	/** The round has results or can get them. */
	started: boolean;
	finished: boolean;
}

/**
 * Where every round of a competition stands, by live round id, in one request.
 * It lets the per-minute cron read only the rounds something can have happened
 * in. Null when the source does not say.
 */
export async function fetchLiveRoundStates(
	competitionId: string,
	liveCompId: string
): Promise<Record<string, LiveRoundState> | null> {
	if (isZktCompetitionId(competitionId)) {
		const detail: any = await ZktFederationService.fetchCompetitionDetail(zktSlugOf(competitionId));
		if (!detail) return null;
		const states: Record<string, LiveRoundState> = {};
		for (const round of (detail.events || []).flatMap((ev: any) => ev.rounds || [])) {
			states[String(round.roundId)] = {
				started: round.status !== 'UPCOMING' || (round.numEntered ?? 0) > 0,
				finished: round.status === 'FINISHED',
			};
		}
		return states;
	}
	if (isWcaV1Id(liveCompId)) return fetchV1RoundStates(liveCompId);

	const axios = (await import('axios')).default;
	const res = await axios.post(WCA_LIVE_ENDPOINT, {
		query: `{ competition(id: "${liveCompId}") { competitionEvents { rounds { id open finished } } } }`,
	}, {timeout: 8000});
	const events = res.data?.data?.competition?.competitionEvents;
	if (!events) return null;
	const states: Record<string, LiveRoundState> = {};
	for (const round of events.flatMap((ce: any) => ce.rounds || [])) {
		states[String(round.id)] = {started: !!round.open || !!round.finished, finished: !!round.finished};
	}
	return states;
}

export interface WcaLiveRecordEntry {
	type: string; // 'single' | 'average'
	tag: string; // 'WR' | 'CR' | 'NR'
	eventId: string;
	attemptResult: number;
	personName: string;
	personCountryIso2?: string;
	roundNumber?: number;
	/** Only the ZKT source sets this; it ships its own event names, including formats the WCA map has no entry for. */
	eventName?: string;
}

export interface CompetitionRecords {
	records: WcaLiveRecordEntry[];
	/** False when a round could not be read, so a record in it may be missing. */
	complete: boolean;
}

/**
 * Lightweight records-only fetch for the record radar cron. Returns only the
 * WR/CR/NR records set within one competition. PR records are dropped since the
 * radar never notifies on them.
 *
 * Takes the live competition id from `getWcaLiveData().compId` (WCA Live's
 * numeric id or a `wcav1:` WCA website id) or a `zkt-<slug>` id. Resolving the source here rather than at each call site is
 * what the two functions above already do, and it is what lets the record radar
 * treat both authorities identically.
 *
 * The ZKT federation only ever produces NR, and only for rounds that have been
 * FINISHED — a national record is written when the round is finalized, not when
 * the time is typed. So these notifications intentionally lag the NR badge shown
 * on the live results screen. That badge sits on still-editable data; this does
 * not.
 */
export async function fetchCompetitionRecords(liveCompId: string): Promise<CompetitionRecords> {
	if (isZktCompetitionId(liveCompId)) {
		const raw = await ZktFederationService.fetchCompetitionRecords(zktSlugOf(liveCompId));
		return {records: zktRecordsToRecordEntries((raw as any)?.items || []) as WcaLiveRecordEntry[], complete: true};
	}
	if (isWcaV1Id(liveCompId)) return fetchV1Records(liveCompId);

	const axios = (await import('axios')).default;

	const res = await axios.post(WCA_LIVE_ENDPOINT, {
		query: `{ competition(id: "${liveCompId}") {
			competitionRecords {
				type tag attemptResult
				result {
					person { name country { iso2 } }
					round { number competitionEvent { event { id } } }
				}
			}
		} }`,
	}, {timeout: 8000});

	// An error answer (HTTP 200) must not read as "no records yet".
	const competition = res.data?.data?.competition;
	if (!competition) throw new Error('WCA Live returned no competition');
	const records = (competition.competitionRecords || [])
		.map((rec: any): WcaLiveRecordEntry => ({
			type: rec.type || '',
			tag: rec.tag || '',
			eventId: rec.result?.round?.competitionEvent?.event?.id || '',
			attemptResult: rec.attemptResult ?? 0,
			personName: rec.result?.person?.name || '',
			personCountryIso2: rec.result?.person?.country?.iso2 || undefined,
			roundNumber: rec.result?.round?.number ?? undefined,
		}))
		.filter((r: WcaLiveRecordEntry) => r.eventId && (r.tag === 'WR' || r.tag === 'CR' || r.tag === 'NR'));
	return {records, complete: true};
}

export interface WcaRecentRecordEntry {
	id: string;
	tag: string; // 'WR' | 'CR' | 'NR'
	type: string; // 'single' | 'average'
	eventId: string;
	eventName: string;
	attemptResult: number;
	personName: string;
	personCountryIso2?: string;
	competitionId?: string; // WCA competition id (wcaId) for deep-linking
	competitionName: string;
	roundNumber?: number;
}

/**
 * Global "recent records" feed — the same source WCA Live uses on its homepage.
 * One call returns the ~100 most recently set records across all competitions.
 */
export async function fetchRecentRecords(): Promise<WcaRecentRecordEntry[]> {
	const axios = (await import('axios')).default;

	const res = await axios.post(WCA_LIVE_ENDPOINT, {
		query: `{ recentRecords {
			id type tag attemptResult
			result {
				person { name country { iso2 } }
				round {
					number
					competitionEvent {
						event { id name }
						competition { id wcaId name }
					}
				}
			}
		} }`,
	}, {timeout: 10000});

	const records = res.data?.data?.recentRecords || [];
	return records
		.map((rec: any): WcaRecentRecordEntry => {
			const ce = rec.result?.round?.competitionEvent;
			return {
				id: rec.id || '',
				tag: rec.tag || '',
				type: rec.type || '',
				eventId: ce?.event?.id || '',
				eventName: ce?.event?.name || '',
				attemptResult: rec.attemptResult ?? 0,
				personName: rec.result?.person?.name || '',
				personCountryIso2: rec.result?.person?.country?.iso2 || undefined,
				competitionId: ce?.competition?.wcaId || undefined,
				competitionName: ce?.competition?.name || '',
				roundNumber: rec.result?.round?.number ?? undefined,
			};
		})
		.filter((r: WcaRecentRecordEntry) => r.eventId && r.tag);
}

/**
 * One round's live results.
 *
 * `competitionId` is optional only for backwards compatibility with WCA call
 * sites: a WCA Live round id is globally unique, but a ZKT round id means
 * nothing without knowing which federation competition it belongs to. Pass it
 * whenever it is known — omitting it for a ZKT round sends the id to WCA Live,
 * which answers with nothing.
 */
export async function fetchLiveRoundResults(
	liveRoundId: string,
	competitionId?: string,
	priority?: FetchPriority
): Promise<WcaLiveRoundData | null> {
	if (competitionId && isZktCompetitionId(competitionId)) {
		const raw = await ZktFederationService.fetchRoundResults(zktSlugOf(competitionId), liveRoundId);
		return raw ? (zktRoundToWcaLiveResults(raw) as WcaLiveRoundData) : null;
	}
	// A WCA website round id carries its competition, so this works without one.
	if (isWcaV1Id(liveRoundId)) return fetchV1RoundResults(liveRoundId, priority);
	// The id is written into the query below and can come from a client.
	if (!/^\d+$/.test(liveRoundId)) return null;

	const axios = (await import('axios')).default;

	const res = await axios.post(WCA_LIVE_ENDPOINT, {
		query: `{ round(id: "${liveRoundId}") {
			id name finished active
			format { numberOfAttempts sortBy }
			results {
				ranking best average
				attempts { result }
				person { id name wcaId country { iso2 } }
				singleRecordTag averageRecordTag advancing advancingQuestionable
			}
		} }`,
	}, {timeout: 8000});

	const round = res.data?.data?.round;
	if (!round) return null;

	return {
		roundActivityCode: liveRoundId,
		roundName: round.name || '',
		active: !!round.active,
		finished: !!round.finished,
		numberOfAttempts: round.format?.numberOfAttempts || 0,
		sortBy: round.format?.sortBy || 'best',
		results: (round.results || []).map((r: any) => ({
			ranking: r.ranking ?? undefined,
			best: r.best ?? 0,
			average: r.average ?? 0,
			attempts: (r.attempts || []).map((a: any) => ({result: a.result})),
			personName: r.person?.name || '',
			personWcaId: r.person?.wcaId || undefined,
			personCountryIso2: r.person?.country?.iso2 || undefined,
			personLiveId: String(r.person?.id || ''),
			singleRecordTag: r.singleRecordTag || undefined,
			averageRecordTag: r.averageRecordTag || undefined,
			advancing: !!r.advancing,
			advancingQuestionable: !!r.advancingQuestionable,
		})),
	};
}

/**
 * One round as the live results screen shows it (the resolver and the socket
 * push). Same as fetchLiveRoundResults except that a WCA dual round comes back
 * merged with the round it is linked to. Anything that reacts to one round on
 * its own (notifications, archives, follows) must keep calling
 * fetchLiveRoundResults: a merged round 2 already carries round 1's results.
 */
export async function fetchLiveRoundView(
	liveRoundId: string,
	v1Options?: Parameters<typeof fetchV1RoundView>[1]
): Promise<WcaLiveRoundData | null> {
	if (isWcaV1Id(liveRoundId)) return fetchV1RoundView(liveRoundId, v1Options);
	return fetchLiveRoundResults(liveRoundId);
}

// MBLD (3x3 Multi-Blind) result decoding — mirrors client shared.tsx formatMbldResult.
function formatMbld(result: number): string {
	const missed = result % 100;
	const seconds = Math.floor(result / 100) % 100000;
	const points = 99 - Math.floor(result / 10000000);
	const solved = points + missed;
	const attempted = solved + missed;
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = seconds % 60;
	const timeStr = h > 0
		? `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
		: `${m}:${s.toString().padStart(2, '0')}`;
	return `${solved}/${attempted} ${timeStr}`;
}

// Event-aware, type-aware record formatter (matches client shared.tsx formatResult).
// FMC single = move count, FMC average = moves x100; MBLD = decoded; else time.
export function formatRecordResult(result: number, eventId: string, isAverage: boolean): string {
	if (result === -1) return 'DNF';
	if (result === -2) return 'DNS';
	if (!result || result <= 0) return '-';
	if (eventId === '333mbf') return formatMbld(result);
	if (eventId === '333fm') return isAverage ? (result / 100).toFixed(2) : String(result);
	const totalSeconds = Math.floor(result / 100);
	const cs = result % 100;
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	return minutes > 0
		? `${minutes}:${seconds.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`
		: `${seconds}.${cs.toString().padStart(2, '0')}`;
}
export {logger};
