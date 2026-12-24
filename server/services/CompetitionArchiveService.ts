import {getPrisma} from '../database';
import {logger} from './logger';
import {WcaApiService} from './WcaApiService';
import {getWcaLiveData, fetchLiveRoundResults, WcaLiveData, WcaLiveRoundData} from './WcaLiveService';
import {getSearchClient, ARCHIVED_COMP_INDEX} from './search';
import {waitForBudget} from './zkt_federation_cache';
import {ZktFederationService} from './ZktFederationService';
import {isZktCompetitionId, zktSlugOf} from './ZktWcaAdapter';

const STALE_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
// A copy missing part of the live results is due again after a day.
const RETRY_INCOMPLETE_MS = 24 * 60 * 60 * 1000;
// A big competition is more requests than one minute allows; the copy can wait.
const LIVE_READ_DEADLINE_MS = 5 * 60 * 1000;
const FREEZE_AGE_DAYS = 30; // freeze competition 30 days after end_date

export interface ArchiveMeta {
	name?: string;
	start_date?: Date;
	end_date?: Date;
	country_iso2?: string | null;
	city?: string | null;
}

export interface ArchiveCacheLiveData {
	wcaLiveData: WcaLiveData | null;
	rounds: Record<string, WcaLiveRoundData | null>; // activityCode -> round result
}

export async function getArchivedCompetition(competitionId: string) {
	return getPrisma().archivedWcaCompetition.findUnique({
		where: {id: competitionId},
	});
}

export function isStaleArchive(archive: {is_frozen: boolean; last_synced_at: Date}): boolean {
	if (archive.is_frozen) return false;
	return Date.now() - archive.last_synced_at.getTime() > STALE_THRESHOLD_MS;
}

/**
 * Is the competition currently active (live ongoing)?
 * start_date <= today <= end_date + 1 day (timezone tolerance)
 *
 * For active competitions, bypass the archive and use live stream — because
 * delegates are entering data in real-time, archive snapshot becomes stale.
 */
export function isCompetitionActive(archive: {start_date: Date; end_date: Date}): boolean {
	const now = new Date();
	now.setHours(0, 0, 0, 0);
	const start = new Date(archive.start_date);
	start.setHours(0, 0, 0, 0);
	const end = new Date(archive.end_date);
	end.setHours(23, 59, 59, 999);
	end.setDate(end.getDate() + 1); // 1 day extra for timezone tolerance
	return now >= start && now <= end;
}

/**
 * Is the competition over (end_date + 1 day tolerance has passed)?
 *
 * Only finished competitions are safe to read from / write to the archive —
 * upcoming and active comps have a moving registration list, so a snapshot
 * would be stale. They must always be read live from WCA instead.
 */
export function isCompetitionFinished(comp: {end_date: Date}): boolean {
	const now = new Date();
	now.setHours(0, 0, 0, 0);
	const end = new Date(comp.end_date);
	end.setHours(23, 59, 59, 999);
	end.setDate(end.getDate() + 1); // 1 day extra for timezone tolerance
	return now > end;
}

/**
 * Fetch a competition from WCA + WCA Live and write to DB (upsert).
 * Idempotent — updates record if it exists, creates if not.
 *
 * @param competitionId WCA competition ID
 * @param meta Optional meta override (during bulk import comes from comp list)
 * @param prefetchedWcif if resolver already fetched this, reuse it — don't fetch again
 */
export function archiveCompetition(
	competitionId: string,
	meta?: ArchiveMeta,
	prefetchedWcif?: any,
	opts?: {onlyIfFinished?: boolean},
): Promise<ArchiveOutcome> {
	// Every view of the page asks for it while the first one is still reading.
	const running = archiving.get(competitionId);
	if (running) return running;
	const task = writeArchive(competitionId, meta, prefetchedWcif, opts).finally(() => archiving.delete(competitionId));
	archiving.set(competitionId, task);
	return task;
}

type ArchiveOutcome = {success: boolean; error?: string};
const archiving = new Map<string, Promise<ArchiveOutcome>>();

async function writeArchive(
	competitionId: string,
	meta?: ArchiveMeta,
	prefetchedWcif?: any,
	opts?: {onlyIfFinished?: boolean},
): Promise<ArchiveOutcome> {
	const prisma = getPrisma();

	// 1. Fetch WCIF (if not prefetched)
	let wcifData: any = prefetchedWcif;
	if (!wcifData) {
		try {
			// A ZKT competition's WCIF comes from the federation, not from WCA. The
			// rest of the archive pipeline is source-agnostic: both produce a WCIF
			// document, and getWcaLiveData/fetchLiveRoundResults already know how to
			// resolve a ZKT competition id.
			wcifData = isZktCompetitionId(competitionId)
				? await ZktFederationService.fetchWcif(zktSlugOf(competitionId))
				: await WcaApiService.fetchCompetitionWcif(competitionId);
		} catch (err: any) {
			logger.warn('[Archive] WCIF fetch failed', {competitionId, err: err?.message});
			return {success: false, error: 'wcif_fetch_failed'};
		}
	}
	if (!wcifData) return {success: false, error: 'wcif_empty'};

	// 2. Extract meta from WCIF or use override
	const name = meta?.name || wcifData.name || competitionId;
	const startDate = meta?.start_date || extractStartDate(wcifData);
	const endDate = meta?.end_date || extractEndDate(wcifData);
	// ZKT is a Turkey-only federation, so a ZKT snapshot always carries TR rather
	// than the null a WCIF-only extraction would leave behind.
	const countryIso2 = meta?.country_iso2 ?? (isZktCompetitionId(competitionId) ? 'TR' : null);
	const city = meta?.city ?? null;

	if (!startDate || !endDate) {
		logger.warn('[Archive] Could not extract dates', {competitionId});
		return {success: false, error: 'date_extract_failed'};
	}

	// Only archive finished competitions when the caller requests it — upcoming
	// and active comps have a moving registration list, so the snapshot would be
	// stale. Those are always read live from WCA instead (see wcaCompetitionDetail).
	// Decided before the live results are read: this runs on every page view, and
	// reading them is a request per round.
	if (opts?.onlyIfFinished && !isCompetitionFinished({end_date: endDate})) {
		return {success: false, error: 'not_finished'};
	}

	// 3. Fetch WCA Live (optional — may not exist for old competitions)
	let liveDataPayload: ArchiveCacheLiveData | null = null;
	let complete = true;
	try {
		const liveData = await getWcaLiveData(competitionId);
		if (liveData) {
			const rounds: Record<string, WcaLiveRoundData | null> = {};
			const deadline = Date.now() + LIVE_READ_DEADLINE_MS;
			// Fetch all rounds in parallel
			await Promise.all(
				liveData.roundMap.map(async (rm) => {
					rounds[rm.activityCode] = await waitForBudget(
						() => fetchLiveRoundResults(rm.liveRoundId, competitionId, 'low'),
						deadline
					).catch(() => {
						complete = false;
						return null;
					});
				}),
			);
			if (!complete) {
				// What the last sync read beats a hole.
				const saved = await prisma.archivedWcaCompetition.findUnique({
					where: {id: competitionId},
					select: {live_data: true},
				});
				const savedRounds = (saved?.live_data as unknown as ArchiveCacheLiveData)?.rounds;
				for (const code of Object.keys(rounds)) rounds[code] ??= savedRounds?.[code] ?? null;
			}
			liveDataPayload = {wcaLiveData: liveData, rounds};
		}
	} catch (err: any) {
		complete = false;
		logger.warn('[Archive] WCA Live fetch failed (skipping)', {competitionId, err: err?.message});
	}
	const lastSyncedAt = new Date(complete ? Date.now() : Date.now() - STALE_THRESHOLD_MS + RETRY_INCOMPLETE_MS);

	// 4. Upsert to DB
	let row: {country_iso2: string | null; city: string | null};
	try {
		row = await prisma.archivedWcaCompetition.upsert({
			where: {id: competitionId},
			create: {
				id: competitionId,
				name,
				start_date: startDate,
				end_date: endDate,
				country_iso2: countryIso2,
				city,
				wcif_data: wcifData,
				live_data: (liveDataPayload as any) ?? undefined,
				last_synced_at: lastSyncedAt,
			},
			update: {
				name,
				start_date: startDate,
				end_date: endDate,
				// Only the import knows these; a later sync keeps them.
				country_iso2: countryIso2 ?? undefined,
				city: city ?? undefined,
				wcif_data: wcifData,
				live_data: (liveDataPayload as any) ?? undefined,
				last_synced_at: lastSyncedAt,
			},
		});
	} catch (err: any) {
		logger.warn('[Archive] DB upsert failed', {competitionId, err: err?.message});
		return {success: false, error: 'db_upsert_failed'};
	}

	// 5. Mirror to ES — fire-and-forget, archive stays in DB even if ES unreachable
	indexCompetitionInES({
		id: competitionId,
		name,
		start_date: startDate,
		end_date: endDate,
		country_iso2: row.country_iso2,
		city: row.city,
		wcif_data: wcifData,
	}).catch((err: any) => {
		logger.warn('[Archive] ES index failed', {competitionId, err: err?.message});
	});

	return {success: true};
}

async function indexCompetitionInES(archive: {
	id: string;
	name: string;
	start_date: Date;
	end_date: Date;
	country_iso2: string | null;
	city: string | null;
	wcif_data: any;
}): Promise<void> {
	const client = getSearchClient();
	if (!client) return;

	const persons = Array.isArray(archive.wcif_data?.persons) ? archive.wcif_data.persons : [];
	const competitors = persons
		.filter((p: any) => p?.registration?.status === 'accepted')
		.map((p: any) => ({
			wca_id: p.wcaId || null,
			name: p.name || '',
		}));

	const eventIds = Array.isArray(archive.wcif_data?.events)
		? archive.wcif_data.events.map((e: any) => e.id).filter(Boolean)
		: [];

	await client.index({
		index: ARCHIVED_COMP_INDEX,
		id: archive.id,
		body: {
			id: archive.id,
			name: archive.name,
			start_date: archive.start_date,
			end_date: archive.end_date,
			country_iso2: archive.country_iso2,
			city: archive.city,
			event_ids: eventIds,
			competitors,
		},
	} as any);
}

/**
 * Mark archives as frozen if end_date is 30 days in the past.
 * Called daily from cron.
 *
 * A frozen copy is never read again, and until then only a page view renews
 * one, so a copy with a hole in its live results gets one last try here.
 */
export async function freezeOldArchives(): Promise<number> {
	const cutoff = new Date();
	cutoff.setDate(cutoff.getDate() - FREEZE_AGE_DAYS);
	cutoff.setHours(0, 0, 0, 0);

	const prisma = getPrisma();
	const due = {is_frozen: false, end_date: {lt: cutoff}};
	// An incomplete copy is dated back when it is written, so a recent date means a whole one.
	const syncedBefore = new Date(Date.now() - STALE_THRESHOLD_MS + RETRY_INCOMPLETE_MS);
	const suspects = await prisma.archivedWcaCompetition.findMany({
		where: {...due, last_synced_at: {lte: syncedBefore}},
		select: {id: true},
	});
	for (const {id} of suspects) {
		const archive = await getArchivedCompetition(id);
		const rounds = (archive?.live_data as unknown as ArchiveCacheLiveData)?.rounds;
		if (rounds && Object.values(rounds).every(Boolean)) continue;
		const res = await archiveCompetition(id);
		if (!res.success) logger.warn('[Archive] last try before freezing failed', {competitionId: id, err: res.error});
	}

	const result = await prisma.archivedWcaCompetition.updateMany({
		where: due,
		data: {is_frozen: true},
	});

	if (result.count > 0) {
		logger.info(`[Archive] Froze ${result.count} old archive(s)`);
	}
	return result.count;
}

function extractStartDate(wcif: any): Date | null {
	const iso = wcif?.schedule?.startDate;
	if (typeof iso !== 'string') return null;
	const d = new Date(iso + 'T00:00:00Z');
	return isNaN(d.getTime()) ? null : d;
}

function extractEndDate(wcif: any): Date | null {
	const start = extractStartDate(wcif);
	const days = wcif?.schedule?.numberOfDays;
	if (!start || typeof days !== 'number' || days < 1) return null;
	const end = new Date(start);
	end.setUTCDate(end.getUTCDate() + days - 1);
	return end;
}
