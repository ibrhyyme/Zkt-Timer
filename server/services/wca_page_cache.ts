// What the competition pages read from WCA's ordinary API (v0): the WCIF and
// the list of upcoming competitions. WCA takes 1.5 to 3.5 s for a WCIF and
// about 5 s for the whole list (measured 2026-12-24), so nobody should wait for
// a copy we already have: a value past its freshness is served at once and
// renewed behind it (zkt_federation_cache.ts).

import {createRedisKey, getValueFromRedis, RedisNamespace, setKeyInRedis} from './redis';
import {logger} from './logger';
import {WcaApiService} from './WcaApiService';
import {
	createRefusalReport,
	createRequestBudget,
	createResilientCache,
	EnvelopeStore,
	isRefusal,
} from './zkt_federation_cache';

export const redisStore: EnvelopeStore = {
	get: (key) => getValueFromRedis({key}),
	set: async (key, value, ttlSeconds) => {
		await setKeyInRedis({key}, value, ttlSeconds);
	},
};

// WCA counts this API apart from the live one, 60 a minute as well. The rest is
// for the crons and searches, which do not come through here.
const cache = createResilientCache({
	store: redisStore,
	budget: createRequestBudget({high: 40, normal: 40, low: 40}),
	report: createRefusalReport('wca_pages'),
});

// Groups and stations move during the competition.
const WCIF_FRESH_MS = 60 * 1000;
// Several MB each, so not the default three days.
const WCIF_KEEP_S = 6 * 60 * 60;
const LIST_FRESH_MS = 2 * 60 * 60 * 1000;

const wcifKey = (competitionId: string) => createRedisKey(RedisNamespace.WCA_WCIF, `page:${competitionId}`).key;

/** The competition page's WCIF. Null when it is not public, or WCA gave none and we never had one. */
export async function readPageWcif(competitionId: string): Promise<any | null> {
	try {
		return await cache.read(
			wcifKey(competitionId),
			() => WcaApiService.readCompetitionWcif(competitionId),
			{freshMs: WCIF_FRESH_MS, keepSeconds: WCIF_KEEP_S}
		);
	} catch (err: any) {
		if (!isRefusal(err)) logger.warn('[WcaPage] WCIF read failed', {competitionId, err: err?.message});
		return null;
	}
}

/** Hand the page a WCIF read elsewhere just now. It ages like one the page read itself. */
export function storePageWcif(competitionId: string, wcif: any): Promise<void> {
	return cache.prime(wcifKey(competitionId), wcif, WCIF_KEEP_S);
}

/** Upcoming competitions, all or of one country. Throws when WCA fails and no list was ever read. */
export function readUpcomingCompetitions(countryIso2?: string): Promise<any[]> {
	return cache.read(
		createRedisKey(RedisNamespace.WCA_COMPETITIONS, `page:${countryIso2 || 'all'}`).key,
		async () => {
			const list = await WcaApiService.fetchUpcomingCompetitions(countryIso2);
			// A country can be without one, the world cannot.
			if (list.length === 0 && !countryIso2) throw Object.assign(new Error('empty competition list'), {status: 502});
			return list.map((c) => ({
				id: c.id,
				name: c.name,
				city: c.city,
				country_iso2: c.country_iso2,
				venue: c.venue || '',
				start_date: c.start_date,
				end_date: c.end_date,
				date_range: c.date_range,
				event_ids: c.event_ids || [],
				latitude_degrees: c.latitude_degrees,
				longitude_degrees: c.longitude_degrees,
				url: c.url,
				competitor_limit: c.competitor_limit || null,
			}));
		},
		{freshMs: LIST_FRESH_MS}
	);
}
