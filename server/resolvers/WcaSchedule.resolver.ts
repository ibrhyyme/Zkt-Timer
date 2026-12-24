import {Resolver, Query, Arg, Ctx, Authorized} from 'type-graphql';
import {
	WcaCompetitionDetail,
	WcaScheduleInput,
	WcaLiveRoundResults,
	WcaLiveRoundInput,
	WcaLiveCompetitionOverview,
	WcaLiveOverviewInput,
	WcaLiveCompetitorResults,
	WcaLiveCompetitorInput,
	WcaRecentRecord,
} from '../schemas/WcaSchedule.schema';
import {GraphQLContext} from '../@types/interfaces/server.interface';
import {getIntegration} from '../models/integration';
import {buildCompetitionDetail, ZktViewerIdentity} from '../services/WcifTransformer';
import {fetchDataFromCache, createRedisKey, RedisNamespace, deleteKeyInRedis, getValueFromRedis, setKeyIfAbsent} from '../services/redis';
import {logger} from '../services/logger';
import {getWcaLiveData as wcaLiveGetData, fetchLiveRoundView as wcaLiveFetchRound, fetchRecentRecords, toZktRoundView} from '../services/WcaLiveService';
import {isWcaV1Id, parseV1PersonId} from '../services/WcaV1LiveAdapter';
import {readPageWcif, redisStore} from '../services/wca_page_cache';
import {fetchV1Overview, fetchV1CompetitorResults} from '../services/WcaV1LiveService';
import {ensureNotificationState} from '../services/WcaNotificationState';
import {ensureLifecycleForViewer} from '../services/CompetitionLifecycleDiscovery';
import {getArchivedCompetition, archiveCompetition, isStaleArchive, isCompetitionFinished} from '../services/CompetitionArchiveService';
import {ZktFederationService} from '../services/ZktFederationService';
import {
	isZktCompetitionId,
	zktSlugOf,
	applyZktOwnRegistration,
	isKnownZktRegistration,
	zktWcifLiveFields,
	zktDetailToLiveOverview,
	zktCompetitorToWcaLive,
	zktRecordsToWcaLive,
	zktRecordsToRecentFeed,
	applyZktDualChance,
} from '../services/ZktWcaAdapter';
import {createRefusalReport, createRequestBudget, createResilientCache, isRefusal} from '../services/zkt_federation_cache';
import {checkRateLimit} from '../services/rate_limit';
import {federationUnavailableError} from '../util/federation_error';
import GraphQLError from '../util/graphql_error';
import {ErrorCode} from '../constants/errors';

function getErrorType(err: any): string {
	if (!err) return 'unknown';
	if (err.code === 'ECONNABORTED' || err.message?.includes('timeout')) return 'timeout';
	if (err.code === 'ENOTFOUND' || err.code === 'ECONNREFUSED') return 'network';
	if (err.response?.status >= 500) return `http_5xx_${err.response.status}`;
	if (err.response?.status >= 400) return `http_4xx_${err.response.status}`;
	if (err.name === 'SyntaxError') return 'parse';
	return 'unknown';
}

const WCA_LIVE_ROUND_TTL = 60;
// A finished round is still reopened or corrected now and then.
const WCA_LIVE_ROUND_FINISHED_TTL = 10 * 60;
// Up to a request per round, so an overview we already have is shown at once
// and renewed behind it. The requests themselves are budgeted where they go out.
const overviewCache = createResilientCache({
	store: redisStore,
	budget: createRequestBudget({high: Infinity, normal: Infinity, low: Infinity}),
	report: createRefusalReport('wca_overview'),
});
const OVERVIEW_FRESH_MS = 30 * 1000;
const OVERVIEW_KEEP_S = 24 * 60 * 60;
const WCA_LIVE_COMPETITOR_TTL = 60;

const WCA_LIVE_ENDPOINT = process.env.WCA_LIVE_API_URL || 'https://live.worldcubeassociation.org/api';

const WCA_RECENT_RECORDS_TTL = 3 * 60; // 3 minutes

/** What `read` answers, or null when it fails or takes longer than `ms`. */
function nullAfter<T>(ms: number, read: Promise<T>): Promise<T | null> {
	return Promise.race([
		read.catch((): null => null),
		new Promise<null>((resolve) => {
			const timer = setTimeout(() => resolve(null), ms);
			(timer as any).unref?.();
		}),
	]);
}

@Resolver()
export class WcaScheduleResolver {
	// Public global "recent records" feed (WCA Live homepage source). No auth so
	// free/anon users can browse it. Cached 3 min — the source changes slowly.
	@Query(() => [WcaRecentRecord])
	async wcaRecentRecords(): Promise<WcaRecentRecord[]> {
		// Two independent feeds, merged. Either source failing must not take the
		// other down — a WCA outage should still show ZKT records and vice versa.
		const [wca, zkt] = await Promise.all([
			fetchDataFromCache(
				createRedisKey(RedisNamespace.WCA_WORLD_RECORDS, 'recent'),
				() => fetchRecentRecords(),
				WCA_RECENT_RECORDS_TTL,
			).catch((err: any) => {
				logger.warn('[WcaRecentRecords] WCA fetch failed', {err: err?.message});
				return [] as any[];
			}),
			// Deliberately small: ZKT records lead the feed, and a single competition
			// can set dozens of them at once (a national federation's first events
			// break records in every round). A larger slice pushed the WCA records
			// off the visible part of the list entirely.
			ZktFederationService.fetchRecentRecords(10).catch((err: any) => {
				logger.warn('[WcaRecentRecords] ZKT fetch failed', {err: err?.message});
				return null;
			}),
		]);

		// ZKT records lead the feed: this is a Turkish federation's own app, so a
		// national record set at a ZKT competition is the more relevant headline.
		// The WCA feed carries no timestamp, so the two cannot be interleaved by
		// date — a stable "ours first" order beats a fabricated one.
		const zktEntries = zktRecordsToRecentFeed((zkt as any)?.items || []);
		return [...zktEntries, ...(wca as any[])] as WcaRecentRecord[];
	}

	@Authorized()
	@Query(() => WcaCompetitionDetail, {nullable: true})
	async wcaCompetitionDetail(
		@Arg('input') input: WcaScheduleInput,
		@Ctx() ctx: GraphQLContext
	): Promise<WcaCompetitionDetail | null> {
		// Login-gated, but a logged-in user could spam random competitionIds, each
		// triggering an upstream fetch (cache miss): WCA's API, or the ZKT
		// federation, whose per-IP allowance every viewer shares. Throttle per user.
		// Normal browsing stays far below this since the client stopped refetching
		// on every mount and prefetch (CompetitionLoader.tsx); the client also
		// treats RATE_LIMITED as "wait and retry", never as a dead end.
		const detailLimit = await checkRateLimit(`wca_detail:user:${ctx.user.id}`, 40, 60);
		if (!detailLimit.allowed) {
			throw new GraphQLError(ErrorCode.RATE_LIMITED, 'Çok fazla istek. Lütfen biraz bekleyin.', {
				i18nKey: 'my_schedule.rate_limited',
			});
		}

		const integration = await getIntegration(ctx.user, 'wca');
		const wcaId = integration?.wca_id || '';
		const wcaUserId = integration?.wca_user_id || '';

		// ZKT (Zeka Kupu Turkiye federation) competition: render through the SAME
		// WCA components by feeding the federation's WCIF into WcifTransformer, then
		// wiring the live surfaces to the federation.
		// The viewer is matched on their LINKED ZKT account, which is the only
		// identity the federation publishes now — matching on wcaId alone left the
		// competitor anonymous on their own competition page.
		if (isZktCompetitionId(input.competitionId)) {
			const zktIntegration = await getIntegration(ctx.user, 'zkt');
			return this.buildZktCompetitionDetail(input.competitionId, wcaId, wcaUserId, ctx.user.id, {
				zktUserId: zktIntegration?.zkt_user_id || null,
				zktId: zktIntegration?.zkt_id || null,
			});
		}

		// 1. First check archive DB — if found and not active, use archived data
		// BUT: if the competition is currently active (live), skip the archive
		// because judges are entering real-time data and the archived snapshot is stale.
		// Use the live stream instead.
		const archive = await getArchivedCompetition(input.competitionId).catch(() => null);
		if (archive && isCompetitionFinished(archive)) {
			const detail = buildCompetitionDetail(archive.wcif_data as any, wcaId, wcaUserId);
			if (detail && archive.live_data) {
				const liveData = (archive.live_data as any).wcaLiveData;
				if (liveData) {
					detail.wcaLiveCompId = liveData.compId;
					detail.wcaLiveCompetitors = liveData.competitors;
					detail.wcaLiveRoundMap = liveData.roundMap;
				}
			}

			// If stale, refresh in background — user doesn't wait
			if (isStaleArchive(archive)) {
				archiveCompetition(input.competitionId).catch((err: any) => {
					logger.warn('[Archive] background re-sync failed', {
						competitionId: input.competitionId,
						err: err?.message,
					});
				});
			}

			// If user is registered and accepted, automatically set up notification state (fire-and-forget)
			if (detail && detail.myRegistrationStatus === 'accepted') {
				const myPerson = (archive.wcif_data as any).persons?.find((p: any) => p.registrantId === detail.myRegistrantId);
				ensureNotificationState(
					ctx.user.id,
					input.competitionId,
					{wcaId, registrantId: detail.myRegistrantId, name: myPerson?.name || ''},
					(archive.wcif_data as any).schedule?.startDate || '',
					(archive.wcif_data as any).schedule?.numberOfDays || 1,
				).catch((err: any) => {
					logger.warn('[WcaNotify] ensureNotificationState failed', {
						competitionId: input.competitionId,
						err: err?.message,
					});
				});
			}

			// Official-results notification for a finished competition whose
			// results are not posted yet. Fire-and-forget, never throws.
			if (detail && detail.myRegistrationStatus === 'accepted') {
				ensureLifecycleForViewer({
					userId: ctx.user.id,
					competitionId: input.competitionId,
					wcif: archive.wcif_data,
					identity: {wcaId, wcaUserId},
				});
			}

			return detail;
		}

		// 2. Archive doesn't exist — fetch current data (WCIF + Live)
		// Asked together, so the first viewer waits for the slower one and not for both.
		const [wcifData, live] = await Promise.all([
			readPageWcif(input.competitionId),
			wcaLiveGetData(input.competitionId).catch((err: any) => {
				if (!isRefusal(err)) {
					logger.warn('[WcaLive] getWcaLiveData failed', {
						competitionId: input.competitionId,
						error: err?.message || String(err),
						errorType: getErrorType(err),
					});
				}
				return null;
			}),
		]);

		if (!wcifData) return null;

		const detail = buildCompetitionDetail(wcifData, wcaId, wcaUserId);

		if (live) {
			detail.wcaLiveCompId = live.compId;
			detail.wcaLiveCompetitors = live.competitors;
			detail.wcaLiveRoundMap = live.roundMap;
		}

		// If user is registered and accepted, automatically set up notification state (fire-and-forget)
		if (detail && detail.myRegistrationStatus === 'accepted') {
			const myPerson = (wcifData as any).persons?.find((p: any) => p.registrantId === detail.myRegistrantId);
			ensureNotificationState(
				ctx.user.id,
				input.competitionId,
				{wcaId, registrantId: detail.myRegistrantId, name: myPerson?.name || ''},
				(wcifData as any).schedule?.startDate || '',
				(wcifData as any).schedule?.numberOfDays || 1,
			).catch((err: any) => {
				logger.warn('[WcaNotify] ensureNotificationState failed', {
					competitionId: input.competitionId,
					err: err?.message,
				});
			});
		}

		// Groups / schedule / official-results tracking for this viewer.
		// Fire-and-forget, never throws.
		if (detail && detail.myRegistrationStatus === 'accepted') {
			ensureLifecycleForViewer({
				userId: ctx.user.id,
				competitionId: input.competitionId,
				wcif: wcifData,
				identity: {wcaId, wcaUserId},
			});
		}

		// 3. Lazy archive — write to DB in background before returning response
		// Pass prefetchedWcif to avoid fetching from WCA again
		archiveCompetition(input.competitionId, undefined, wcifData, {onlyIfFinished: true}).catch((err: any) => {
			logger.warn('[Archive] lazy archive failed', {
				competitionId: input.competitionId,
				err: err?.message,
			});
		});

		return detail;
	}

	@Authorized()
	@Query(() => WcaLiveCompetitionOverview, {nullable: true})
	async wcaLiveCompetitionOverview(
		@Arg('input') input: WcaLiveOverviewInput
	): Promise<WcaLiveCompetitionOverview | null> {
		try {
			if (isZktCompetitionId(input.competitionId)) {
				const slug = zktSlugOf(input.competitionId);
				// Records live on their own federation endpoint; fetch alongside the
				// detail so the overview arrives complete in one round trip. A record
				// fetch failure must not blank the whole overview.
				// A federation outage with nothing cached is not "this competition
				// has no live results": it is surfaced as UPSTREAM_UNAVAILABLE so the
				// tab keeps what it shows and retries, instead of claiming the
				// competition is not on ZKT Live.
				const [d, recordsPayload] = await Promise.all([
					ZktFederationService.fetchCompetitionDetail(slug).catch((err: any) => {
						throw federationUnavailableError(err, {competitionId: input.competitionId, surface: 'overview'});
					}),
					ZktFederationService.fetchCompetitionRecords(slug).catch(() => null),
				]);
				if (!d) return null;
				const overview = zktDetailToLiveOverview(d, input.competitionId);
				overview.records = zktRecordsToWcaLive((recordsPayload as any)?.items || []);
				return overview as WcaLiveCompetitionOverview;
			}

			return await overviewCache.read(
				createRedisKey(RedisNamespace.WCA_WCIF, `overview:${input.competitionId}`).key,
				() =>
					this.fetchLiveOverview(input.competitionId).catch((err: any) => {
						// One competition's failure, never a reason to pause the others.
						throw Object.assign(new Error(err?.message), {status: 502});
					}),
				{freshMs: OVERVIEW_FRESH_MS, keepSeconds: OVERVIEW_KEEP_S}
			);
		} catch (err: any) {
			// Deliberate errors (federation unavailable) go to the client as they are.
			if (err instanceof GraphQLError) throw err;
			if (!isRefusal(err)) logger.warn('[WcaLive] overview failed', {
				competitionId: input.competitionId,
				error: err?.message || String(err),
				errorType: getErrorType(err),
			});
			return null;
		}
	}

	@Authorized()
	@Query(() => WcaLiveRoundResults, {nullable: true})
	async wcaLiveRoundResults(
		@Arg('input') input: WcaLiveRoundInput
	): Promise<WcaLiveRoundResults | null> {
		try {
			if (isZktCompetitionId(input.competitionId)) {
				const r = await ZktFederationService.fetchRoundResults(
					zktSlugOf(input.competitionId),
					input.liveRoundId
				);
				if (!r) return null;
				return (await toZktRoundView(input.competitionId, r)) as WcaLiveRoundResults;
			}

			const cacheKey = createRedisKey(
				RedisNamespace.WCA_WCIF,
				`liveround:${input.competitionId}:${input.liveRoundId}`
			);

			const cached = await getValueFromRedis(cacheKey);
			if (cached) return JSON.parse(cached);

			const result: WcaLiveRoundResults | null = await wcaLiveFetchRound(input.liveRoundId);
			// An empty round is not stored, so the next request asks again.
			if (result?.results?.length > 0) {
				const ttl = result.finished ? WCA_LIVE_ROUND_FINISHED_TTL : WCA_LIVE_ROUND_TTL;
				if (!(await setKeyIfAbsent(cacheKey, JSON.stringify(result), ttl))) {
					// The live poller stored a newer copy while this one was on its way.
					const newer = await getValueFromRedis(cacheKey);
					if (newer) return JSON.parse(newer);
				}
			}

			return result;
		} catch (err: any) {
			if (!isRefusal(err)) logger.warn('[WcaLive] round results failed', {
				liveRoundId: input.liveRoundId,
				error: err?.message || String(err),
				errorType: getErrorType(err),
			});
			return null;
		}
	}

	@Authorized()
	@Query(() => WcaLiveCompetitorResults, {nullable: true})
	async wcaLiveCompetitorResults(
		@Arg('input') input: WcaLiveCompetitorInput
	): Promise<WcaLiveCompetitorResults | null> {
		try {
			if (isZktCompetitionId(input.competitionId)) {
				// personLiveId here is the competition-local registrantId (the WCIF
				// registrantId == federation registration_number), not a WCA Live id.
				const c = await ZktFederationService.fetchCompetitorDetail(
					zktSlugOf(input.competitionId),
					input.personLiveId
				);
				if (!c) return null;
				return zktCompetitorToWcaLive(c) as WcaLiveCompetitorResults;
			}

			// WCA website live results: the id names the competition and the
			// registration. Validated before it becomes a cache key or a request
			// path, so a made-up id leaves nothing behind.
			if (isWcaV1Id(input.personLiveId)) {
				const person = parseV1PersonId(input.personLiveId);
				if (!person) return null;
				return fetchDataFromCache(
					createRedisKey(
						RedisNamespace.WCA_WCIF,
						`livecompetitor:${person.competitionId}:v1:${person.registrationId}`
					),
					() => fetchV1CompetitorResults(input.personLiveId),
					WCA_LIVE_COMPETITOR_TTL
				);
			}

			// personLiveId must be numeric (WCA Live person ID), sanitize for safety
			const sanitizedId = String(parseInt(input.personLiveId, 10));
			if (sanitizedId === 'NaN') return null;

			const cacheKey = createRedisKey(
				RedisNamespace.WCA_WCIF,
				`livecompetitor:${input.competitionId}:${sanitizedId}`
			);

			const result = await fetchDataFromCache(
				cacheKey,
				() => this.fetchLiveCompetitorResults(sanitizedId),
				WCA_LIVE_COMPETITOR_TTL
			);

			// If empty/null result returned, clear cache so next request retries
			if (!result || !result.results || result.results.length === 0) {
				try {
					await deleteKeyInRedis(cacheKey);
				} catch (err: any) {
					logger.warn('[WcaLive] cache delete failed', {error: err?.message});
				}
			}

			return result;
		} catch (err: any) {
			if (!isRefusal(err)) logger.warn('[WcaLive] competitor results failed', {
				personLiveId: input.personLiveId,
				error: err?.message || String(err),
				errorType: getErrorType(err),
			});
			return null;
		}
	}

	/**
	 * Build a ZKT competition detail, archive-first for finished competitions.
	 *
	 * Mirrors the WCA path deliberately: a finished competition is served from
	 * the local snapshot (so it keeps opening even when the federation is down or
	 * slow), an upcoming/live one always goes to the federation because its
	 * registrant list and results are still moving. If the federation is
	 * unreachable and a snapshot exists, the snapshot is used regardless of age —
	 * stale data beats an empty page.
	 */
	private async buildZktCompetitionDetail(
		competitionId: string,
		wcaId: string,
		wcaUserId: string,
		userId: string,
		zkt?: ZktViewerIdentity
	): Promise<WcaCompetitionDetail | null> {
		const slug = zktSlugOf(competitionId);

		// Which rounds are Dual Chance is not in WCIF (it only shows two "Şans"
		// activities under one round code); the federation detail carries the flag.
		// It is the same cached key the live overview reads, so usually no extra
		// federation call. Capped so a slow federation never holds up a page that
		// would otherwise come straight from the archive: without it the rounds just
		// show no chance labels.
		const fedDetail: Promise<any> = nullAfter(3000, ZktFederationService.fetchCompetitionDetail(slug));

		// The viewer's own entry for this competition. Personal, so it is read per
		// member and never stored with the page. Asked only when the WCIF does not
		// say, and a site that does not answer costs the label, not the page.
		const readOwnRegistration = async (): Promise<any> => {
			if (!zkt?.zktUserId || !process.env.ZKT_INTERNAL_API_SECRET) return null;
			// Longer than the cache waits before it falls back to its last copy.
			const mine: any = await nullAfter(5000, ZktFederationService.fetchAccountCompetitions(zkt.zktUserId));
			return mine?.items?.find((c: any) => c.slug === slug || c.id === slug) ?? null;
		};

		const finishWith = async (wcif: any, liveOverride?: any): Promise<WcaCompetitionDetail | null> => {
			const detail = buildCompetitionDetail(wcif, wcaId, wcaUserId, zkt);
			if (!detail) return null;
			applyZktDualChance(detail, await fedDetail, wcif);
			detail.competitionId = competitionId; // keep the prefixed id for sub-routes
			if (liveOverride) {
				detail.wcaLiveCompId = liveOverride.compId;
				detail.wcaLiveCompetitors = liveOverride.competitors;
				detail.wcaLiveRoundMap = liveOverride.roundMap;
			} else {
				const live = zktWcifLiveFields(
					wcif,
					competitionId,
					detail.competitors.map((c) => ({wcaId: c.wcaId, registrantId: c.registrantId, name: c.name}))
				);
				detail.wcaLiveCompId = live.wcaLiveCompId;
				detail.wcaLiveRoundMap = live.wcaLiveRoundMap;
				detail.wcaLiveCompetitors = live.wcaLiveCompetitors;
			}
			if (detail.info) detail.info.wcaUrl = `https://zekakuputurkiye.com/competitions/zkt/${slug}`;

			// Same round/result notification wiring a WCA competition gets. Without
			// this a user registered for a ZKT competition had no notification state
			// row, so the cron never had anything to notify them about.
			// Gated on the RESOLVED person, not on wcaId: federation members have no
			// WCA id, so the old `wcaId &&` guard silently skipped every one of them.
			// The cron finds a ZKT competitor by registration number (live_person_match.ts).
			if (detail.myRegistrantId != null && detail.myRegistrationStatus === 'accepted') {
				const myPerson = wcif?.persons?.find(
					(p: any) => p.registrantId === detail.myRegistrantId
				);
				ensureNotificationState(
					userId,
					competitionId,
					// No WCA id on a ZKT row: the federation publishes none, so storing
					// the viewer's own would be a key that matches nothing here and
					// reads as if the person competed under it.
					{registrantId: detail.myRegistrantId, name: myPerson?.name || ''},
					wcif?.schedule?.startDate || '',
					wcif?.schedule?.numberOfDays || 1,
				).catch((err: any) => {
					logger.warn('[WcaNotify] ZKT ensureNotificationState failed', {
						competitionId,
						err: err?.message,
					});
				});

				// Groups / schedule / official-results tracking, matched on the
				// linked ZKT account like the page itself. Fire-and-forget.
				ensureLifecycleForViewer({
					userId,
					competitionId,
					wcif,
					identity: {wcaId, wcaUserId, zktUserId: zkt?.zktUserId, zktId: zkt?.zktId},
				});
			}
			// After the wiring above, which needs the registration number of the WCIF.
			applyZktOwnRegistration(
				detail,
				isKnownZktRegistration(detail.myRegistrationStatus) ? null : await readOwnRegistration()
			);
			return detail;
		};

		const archive = await getArchivedCompetition(competitionId).catch(() => null);

		if (archive && isCompetitionFinished(archive)) {
			if (isStaleArchive(archive)) {
				archiveCompetition(competitionId).catch((err: any) => {
					logger.warn('[Archive] ZKT background re-sync failed', {competitionId, err: err?.message});
				});
			}
			return finishWith(archive.wcif_data as any, (archive.live_data as any)?.wcaLiveData);
		}

		let wcif: any = null;
		let fetchError: unknown = null;
		try {
			wcif = await ZktFederationService.fetchWcif(slug);
		} catch (err: any) {
			fetchError = err;
			logger.warn('[Zkt] WCIF fetch failed', {competitionId, err: err?.message});
		}

		if (!wcif) {
			// Federation unavailable: fall back to whatever snapshot exists, even a
			// stale one, rather than showing nothing.
			if (archive) {
				return finishWith(archive.wcif_data as any, (archive.live_data as any)?.wcaLiveData);
			}
			// null means the federation answered 404 (not public or no such
			// competition), and the page says the schedule is not available. A
			// failed fetch is a different thing: returning null for it is what made
			// the page claim "Schedule data is not available for this competition
			// yet" on competition day, when the federation was only refusing us.
			if (fetchError) throw federationUnavailableError(fetchError, {competitionId, surface: 'wcif'});
			return null;
		}

		// Lazy archive, same policy as WCA: only snapshot once the competition is
		// over, so an in-progress registrant list never gets frozen.
		archiveCompetition(competitionId, undefined, wcif, {onlyIfFinished: true}).catch((err: any) => {
			logger.warn('[Archive] ZKT lazy archive failed', {competitionId, err: err?.message});
		});

		return finishWith(wcif);
	}

	private async fetchPodiumsForRounds(rounds: {liveRoundId: string; eventId: string; eventName: string; sortBy: string}[]): Promise<any[]> {
		if (rounds.length === 0) return [];
		const axios = (await import('axios')).default;

		const results = await Promise.all(rounds.map(async (r) => {
			try {
				const res = await axios.post(WCA_LIVE_ENDPOINT, {
					query: `{ round(id: "${r.liveRoundId}") {
						format { sortBy }
						results {
							ranking best average
							person { name country { iso2 } }
							singleRecordTag averageRecordTag
						}
					} }`,
				}, {timeout: 6000});
				const round = res.data?.data?.round;
				if (!round) return null;
				const top3 = (round.results || [])
					.filter((x: any) => x.ranking != null && x.ranking <= 3)
					.slice(0, 3)
					.map((x: any) => ({
						ranking: x.ranking,
						personName: x.person?.name || '',
						personCountryIso2: x.person?.country?.iso2 || undefined,
						best: x.best || 0,
						average: x.average || 0,
						singleRecordTag: x.singleRecordTag || undefined,
						averageRecordTag: x.averageRecordTag || undefined,
					}));
				if (top3.length === 0) return null;
				return {
					eventId: r.eventId,
					eventName: r.eventName,
					sortBy: round.format?.sortBy || r.sortBy || 'best',
					entries: top3,
				};
			} catch (err: any) {
				logger.warn('[WcaLive] podium fetch failed', {
					liveRoundId: r.liveRoundId,
					error: err?.message,
				});
				return null;
			}
		}));

		return results.filter((x) => x != null);
	}

	private async fetchLiveOverview(competitionId: string): Promise<WcaLiveCompetitionOverview | null> {
		const axios = (await import('axios')).default;

		// First get liveCompId
		const liveData = await wcaLiveGetData(competitionId);
		if (!liveData) return null;
		if (isWcaV1Id(liveData.compId)) return fetchV1Overview(liveData.compId);

		const res = await axios.post(WCA_LIVE_ENDPOINT, {
			query: `{ competition(id: "${liveData.compId}") {
				id name
				competitionEvents {
					event { id name }
					rounds {
						id number name open finished active numEnteredResults numResults
						format { numberOfAttempts sortBy }
						timeLimit { centiseconds cumulativeRoundWcifIds }
						cutoff { attemptResult numberOfAttempts }
						advancementCondition { type level }
					}
				}
				venues {
					name
					rooms {
						name color
						activities { id name activityCode startTime endTime }
					}
				}
				competitionRecords {
					type tag attemptResult
					result {
						person { name country { iso2 } }
						round { number competitionEvent { event { id name } } }
					}
				}
			} }`,
		}, {timeout: 8000});

		const comp = res.data?.data?.competition;
		if (!comp) return null;

		// For podium: find last finished round of each event
		const finalRounds: {liveRoundId: string; eventId: string; eventName: string; sortBy: string}[] = [];
		for (const ce of comp.competitionEvents || []) {
			const rounds = ce.rounds || [];
			const finished = rounds.filter((r: any) => r.finished);
			if (finished.length === 0) continue;
			// Last finished round (highest number)
			const last = finished.reduce((a: any, b: any) => (a.number > b.number ? a : b));
			// Only select event's general final (last finished) when all rounds are finished;
			// stricter: only compute if all rounds finished
			const allFinished = rounds.every((r: any) => r.finished);
			if (!allFinished) continue;
			finalRounds.push({
				liveRoundId: String(last.id),
				eventId: ce.event?.id || '',
				eventName: ce.event?.name || '',
				sortBy: last.format?.sortBy || 'best',
			});
		}

		const podiums = await this.fetchPodiumsForRounds(finalRounds);

		return {
			compId: String(comp.id),
			name: comp.name || '',
			podiums,
			events: (comp.competitionEvents || []).map((ce: any) => ({
				eventId: ce.event?.id || '',
				eventName: ce.event?.name || '',
				rounds: (ce.rounds || []).map((r: any) => ({
					liveRoundId: String(r.id),
					number: r.number || 0,
					name: r.name || '',
					open: !!r.open,
					finished: !!r.finished,
					active: !!r.active,
					numEntered: r.numEnteredResults || 0,
					numResults: r.numResults || 0,
					format: r.format ? {
						numberOfAttempts: r.format.numberOfAttempts || 0,
						sortBy: r.format.sortBy || 'best',
					} : undefined,
					timeLimit: r.timeLimit ? {
						centiseconds: r.timeLimit.centiseconds || 0,
						cumulativeRoundWcifIds: r.timeLimit.cumulativeRoundWcifIds || [],
					} : undefined,
					cutoff: r.cutoff ? {
						attemptResult: r.cutoff.attemptResult || 0,
						numberOfAttempts: r.cutoff.numberOfAttempts || 0,
					} : undefined,
					advancementCondition: r.advancementCondition ? {
						type: r.advancementCondition.type || 'ranking',
						level: r.advancementCondition.level || 0,
					} : undefined,
				})),
			})),
			schedule: (comp.venues || []).map((v: any) => ({
				name: v.name || '',
				rooms: (v.rooms || []).map((rm: any) => ({
					name: rm.name || '',
					color: rm.color || undefined,
					activities: (rm.activities || []).map((a: any) => ({
						activityId: Number(a.id) || 0,
						name: a.name || '',
						activityCode: a.activityCode || '',
						startTime: a.startTime || '',
						endTime: a.endTime || '',
					})),
				})),
			})),
			records: (comp.competitionRecords || []).map((rec: any) => ({
				type: rec.type || '',
				tag: rec.tag || '',
				eventId: rec.result?.round?.competitionEvent?.event?.id || '',
				eventName: rec.result?.round?.competitionEvent?.event?.name || '',
				attemptResult: rec.attemptResult || 0,
				personName: rec.result?.person?.name || '',
				personCountryIso2: rec.result?.person?.country?.iso2 || undefined,
				roundNumber: rec.result?.round?.number || undefined,
			})),
		};
	}

	private async fetchLiveCompetitorResults(personLiveId: string): Promise<WcaLiveCompetitorResults | null> {
		const axios = (await import('axios')).default;

		const res = await axios.post(WCA_LIVE_ENDPOINT, {
			query: `{ person(id: "${personLiveId}") {
				id name wcaId
				country { iso2 }
				results {
					ranking best average
					attempts { result }
					singleRecordTag averageRecordTag advancing advancingQuestionable
					round {
						number name
						format { numberOfAttempts sortBy }
						competitionEvent { event { id name } }
					}
				}
			} }`,
		}, {timeout: 8000});

		const person = res.data?.data?.person;
		if (!person) return null;

		// Sort rounds by event ID, then by round number
		const sorted = (person.results || []).slice().sort((a: any, b: any) => {
			const eA = a.round?.competitionEvent?.event?.id || '';
			const eB = b.round?.competitionEvent?.event?.id || '';
			if (eA !== eB) return eA.localeCompare(eB);
			return (a.round?.number || 0) - (b.round?.number || 0);
		});

		return {
			personName: person.name || '',
			personWcaId: person.wcaId || undefined,
			personCountryIso2: person.country?.iso2 || undefined,
			results: sorted.map((r: any) => ({
				eventId: r.round?.competitionEvent?.event?.id || '',
				eventName: r.round?.competitionEvent?.event?.name || '',
				roundNumber: r.round?.number || 0,
				roundName: r.round?.name || '',
				ranking: r.ranking ?? undefined,
				best: r.best ?? 0,
				average: r.average ?? 0,
				attempts: (r.attempts || []).map((a: any) => ({result: a.result})),
				singleRecordTag: r.singleRecordTag || undefined,
				averageRecordTag: r.averageRecordTag || undefined,
				advancing: !!r.advancing,
				advancingQuestionable: !!r.advancingQuestionable,
				format: r.round?.format ? {
					numberOfAttempts: r.round.format.numberOfAttempts || 0,
					sortBy: r.round.format.sortBy || 'best',
				} : undefined,
			})),
		};
	}
}
