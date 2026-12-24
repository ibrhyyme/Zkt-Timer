import axios from 'axios';
import { Integration } from '../schemas/Integration.schema';
import { RedisNamespace, createRedisKey, fetchDataFromCache } from './redis';

export interface WcaPersonalRecord {
	single?: {
		best: number;
		world_rank: number;
		continent_rank: number;
		country_rank: number;
	};
	average?: {
		best: number;
		world_rank: number;
		continent_rank: number;
		country_rank: number;
	};
}

export interface WcaMedals {
	gold: number;
	silver: number;
	bronze: number;
	total: number;
}

export interface WcaRecordCounts {
	national: number;
	continental: number;
	world: number;
	total: number;
}

export interface WcaPerson {
	wca_id: string;
	name: string;
	country_iso2: string;
	personal_records: Record<string, WcaPersonalRecord>;
	competition_count: number;
	medals: WcaMedals;
	records: WcaRecordCounts;
}

export class WcaApiService {
	private static readonly BASE_URL = 'https://www.worldcubeassociation.org/api/v0';

	/**
	 * Fetch person data from WCA API using WCA ID
	 */
	static async fetchPersonData(wcaId: string): Promise<WcaPerson | null> {
		try {
			return await this.fetchPersonDataOrThrow(wcaId);
		} catch (error) {
			console.error(`Failed to fetch WCA person data for ${wcaId}:`, error.message);
			return null;
		}
	}

	/**
	 * Like fetchPersonData, but a failure throws with the axios response intact,
	 * so a batch caller (the nightly refresh) can tell a 429 apart and back off.
	 */
	static async fetchPersonDataOrThrow(wcaId: string): Promise<WcaPerson> {
		const response = await axios.get(`${this.BASE_URL}/persons/${encodeURIComponent(wcaId)}`, {
			timeout: 15000,
		});
		const data = response.data;
		// WCA API response: {person: {name, country_iso2, ...}, personal_records: {...}, ...}
		// Flatten person fields into top level for our interface
		return {
			...data,
			wca_id: data.person?.wca_id || wcaId,
			name: data.person?.name || '',
			country_iso2: data.person?.country_iso2 || data.person?.country?.iso2 || '',
		};
	}

	/**
	 * Fetch WCA records for a user using their integration
	 */
	static async fetchWcaRecordsForUser(integration: Integration): Promise<WcaPerson | null> {
		if (!integration.wca_id) {
			throw new Error('User does not have a WCA ID');
		}

		return this.fetchPersonData(integration.wca_id);
	}

	/**
	 * Format WCA time from centiseconds to readable format
	 * @param centiseconds Time in centiseconds (e.g., 1234 = 12.34 seconds)
	 */
	static formatTime(centiseconds: number): string {
		if (!centiseconds) return '—';

		const minutes = Math.floor(centiseconds / 6000);
		const seconds = Math.floor((centiseconds % 6000) / 100);
		const cs = centiseconds % 100;

		if (minutes > 0) {
			return `${minutes}:${seconds.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
		} else {
			return `${seconds}.${cs.toString().padStart(2, '0')}`;
		}
	}

	/**
	 * Get supported WCA events (cube types that we want to show)
	 */
	static getSupportedEvents(): string[] {
		return [
			'333',    // 3x3x3 Cube
			'222',    // 2x2x2 Cube
			'444',    // 4x4x4 Cube
			'555',    // 5x5x5 Cube
			'666',    // 6x6x6 Cube
			'777',    // 7x7x7 Cube
			'333bf',  // 3x3x3 Blindfolded
			'333fm',  // 3x3x3 Fewest Moves
			'333oh',  // 3x3x3 One-Handed
			'333ft',  // 3x3x3 With Feet
			'minx',   // Megaminx
			'pyram',  // Pyraminx
			'clock',  // Clock
			'skewb',  // Skewb
			'sq1',    // Square-1
			'444bf',  // 4x4x4 Blindfolded
			'555bf',  // 5x5x5 Blindfolded
			'333mbf'  // 3x3x3 Multi-Blind
		];
	}

	/**
	 * Fetch ongoing and upcoming WCA competitions (parallel pages).
	 *
	 * Bounded by the END date (`ongoing_and_future`), never the start date. A
	 * competition runs one to five days, and a start-date bound drops every one
	 * that began before it while it is still running: the old "from the 1st of
	 * this month" bound took a two-day competition that started on 31 October
	 * out of the list on its second day.
	 *
	 * The bound is yesterday so the record radar keeps its one-day tail after a
	 * competition ends; callers that list only running competitions drop the
	 * finished ones themselves.
	 */
	static async fetchUpcomingCompetitions(countryIso2?: string): Promise<any[]> {
		try {
			const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];

			const PER_PAGE = 100;
			// 483 competitions were announced worldwide on 2026-12-17; at 5 pages a busy
			// season cut the latest ones off without a sign, which a country filter shows.
			const MAX_PAGES = 8;

			const baseParams: Record<string, any> = {
				ongoing_and_future: yesterday,
				// A total order, not just the date: dozens of competitions share a start
				// date, and with ties the WCA is free to order them differently per request.
				// A page then repeats rows from the one before and loses others (11 of 500).
				sort: 'start_date,end_date,name',
				per_page: PER_PAGE,
			};

			if (countryIso2) {
				baseParams.country_iso2 = countryIso2;
			}

			// Fetch page 1, calculate total pages
			const firstRes = await axios.get(`${this.BASE_URL}/competitions`, {
				params: { ...baseParams, page: 1 },
				timeout: 15000,
			});

			const firstPage: any[] = firstRes.data || [];
			const totalHeader = firstRes.headers['total'];
			const total = totalHeader ? parseInt(totalHeader, 10) : firstPage.length;
			const totalPages = Math.min(Math.ceil(total / PER_PAGE), MAX_PAGES);

			if (totalPages <= 1) {
				return firstPage.filter((c: any) => !c.cancelled_at);
			}

			// Fetch remaining pages in parallel
			const pagePromises = [];
			for (let p = 2; p <= totalPages; p++) {
				pagePromises.push(
					axios.get(`${this.BASE_URL}/competitions`, {
						params: { ...baseParams, page: p },
						timeout: 15000,
					}).then((r) => r.data || [])
				);
			}

			const restPages = await Promise.all(pagePromises);
			const allCompetitions = [firstPage, ...restPages].flat();

			// The list can still shift between the parallel requests if a competition is
			// announced in the meantime.
			const seen = new Set<string>();
			return allCompetitions.filter((c: any) => {
				if (c.cancelled_at || seen.has(c.id)) return false;
				seen.add(c.id);
				return true;
			});
		} catch (error) {
			// Swallowing the error and returning [] is dangerous — client treats this as "truly empty"
			// and shows "not found". Throw to ensure client opens real error UI.
			console.error('[WCA API] fetchUpcomingCompetitions error:', error.message);
			throw Object.assign(new Error(`WCA API fetch failed: ${error.message}`), {
				status: error.response?.status,
				code: error.code,
			});
		}
	}

	/**
	 * Map WCA event codes to readable names (Turkish)
	 */
	static getEventName(eventCode: string): string {
		const eventNames: Record<string, string> = {
			'333': '3x3',
			'222': '2x2',
			'444': '4x4',
			'555': '5x5',
			'666': '6x6',
			'777': '7x7',
			'333bf': '3x3 Gözü Kapalı',
			'333fm': '3x3 En Az Hamle',
			'333oh': '3x3 Tek El',
			'333ft': '3x3 Ayakla',
			'minx': 'Megaminx',
			'pyram': 'Pyraminx',
			'clock': 'Clock',
			'skewb': 'Skewb',
			'sq1': 'Square-1',
			'444bf': '4x4 Gözü Kapalı',
			'555bf': '5x5 Gözü Kapalı',
			'333mbf': '3x3 Çoklu Gözü Kapalı'
		};

		return eventNames[eventCode] || eventCode;
	}

	/**
	 * Abbreviated event names for notifications and brief display.
	 * Instead of "3x3x3 Cube" use "3x3", instead of "3x3x3 One-Handed" use "3x3 OH", etc.
	 */
	static getShortEventName(eventCode: string): string {
		const shortNames: Record<string, string> = {
			'333': '3x3',
			'222': '2x2',
			'444': '4x4',
			'555': '5x5',
			'666': '6x6',
			'777': '7x7',
			'333bf': '3x3 BLD',
			'333fm': 'FMC',
			'333oh': '3x3 OH',
			'333ft': '3x3 Feet',
			'minx': 'Megaminx',
			'pyram': 'Pyraminx',
			'clock': 'Clock',
			'skewb': 'Skewb',
			'sq1': 'Square-1',
			'444bf': '4x4 BLD',
			'555bf': '5x5 BLD',
			'333mbf': 'MBLD',
		};

		return shortNames[eventCode] || eventCode;
	}

	/**
	 * Tracks the last logged WCIF error per competition to avoid log spam when
	 * a cron retries the same failing fetch on every tick.
	 */
	private static readonly lastWcifError = new Map<string, string>();

	/**
	 * Fetch public WCIF data for a competition.
	 * WCIF payloads for large competitions (e.g. continental championships) can be
	 * several MB, so this uses a longer timeout than other WCA API calls.
	 */
	static async fetchCompetitionWcif(competitionId: string): Promise<any | null> {
		try {
			const wcif = await this.readCompetitionWcif(competitionId);
			this.lastWcifError.delete(competitionId);
			return wcif;
		} catch (error) {
			// Only log when the error message changes, so repeated cron failures
			// for the same competition don't flood the logs.
			if (this.lastWcifError.get(competitionId) !== error.message) {
				this.lastWcifError.set(competitionId, error.message);
				console.error(`Failed to fetch WCIF for competition ${competitionId}:`, error.message);
			}
			return null;
		}
	}

	/** The same read for a caller that needs to know a failure (throws) from "not public" (null). */
	static async readCompetitionWcif(competitionId: string): Promise<any | null> {
		try {
			const response = await axios.get(`${this.BASE_URL}/competitions/${competitionId}/wcif/public`, {
				timeout: 45000,
			});
			return response.data;
		} catch (error) {
			const status = error.response?.status;
			if (status === 404) return null;
			throw Object.assign(new Error(error.message), {status, code: error.code});
		}
	}

	/**
	 * Fetch user's registered competitions using OAuth token
	 * Uses /api/v0/competitions/mine endpoint
	 *
	 * "mine" is not only registrations: WCA adds every competition the user
	 * organizes or delegates, unannounced ones included (User#my_competitions).
	 * Those are dropped here via `visible?`: a test competition someone once added
	 * the user to as organizer sat in "Yarışmalarım" as "Kayıtlısın" forever, and
	 * its page cannot open anyway because the public WCIF of a hidden competition
	 * is a 404. A missing field keeps the competition.
	 */
	static async fetchMyCompetitions(authToken: string): Promise<any[]> {
		try {
			const response = await axios.get(`${this.BASE_URL}/competitions/mine`, {
				headers: { Authorization: `Bearer ${authToken}` },
				timeout: 15000,
			});
			const data = response.data;
			const comps = [
				...(data?.future_competitions || []),
				...(data?.ongoing_competitions || []),
			];
			return comps.filter((c: any) => !c['cancelled?'] && c['visible?'] !== false);
		} catch (error) {
			console.error('Failed to fetch my competitions:', error.message);
			return [];
		}
	}

	/**
	 * Search WCA competitions by name (includes past competitions)
	 */
	static async searchCompetitions(query: string): Promise<any[]> {
		try {
			const response = await axios.get(`${this.BASE_URL}/competitions`, {
				params: { q: query, sort: '-start_date', per_page: 25 },
				timeout: 15000,
			});
			return (response.data || []).filter((c: any) => !c.cancelled_at);
		} catch (error) {
			console.error(`Failed to search WCA competitions:`, error.message);
			return [];
		}
	}

	/**
	 * Fetch a single competition's public record (name, dates, venue, city).
	 * Deliberately not the WCIF: WCIF payloads reach several MB for large
	 * competitions, and the calendar export only needs the header fields.
	 * Null means WCA does not know it; an outage throws, or the calendar would
	 * remember "no such competition" for hours.
	 */
	static async fetchCompetitionInfo(competitionId: string): Promise<any | null> {
		try {
			const response = await axios.get(`${this.BASE_URL}/competitions/${competitionId}`, {
				timeout: 15000,
			});
			return response.data || null;
		} catch (error) {
			if (error.response?.status === 404) return null;
			console.error(`Failed to fetch WCA competition ${competitionId}:`, error.message);
			throw error;
		}
	}

	/**
	 * Fetch all competition results for a person
	 */
	static async fetchPersonResults(wcaId: string): Promise<any[]> {
		try {
			const response = await axios.get(`${this.BASE_URL}/persons/${wcaId}/results`);
			return response.data || [];
		} catch (error) {
			console.error(`Failed to fetch WCA results for ${wcaId}:`, error.message);
			return [];
		}
	}

	/**
	 * Like fetchPersonResults, but a failure throws instead of reading as "no
	 * results". The official-results notification has to tell "did not compete"
	 * apart from "WCA did not answer".
	 */
	static async fetchPersonResultsOrThrow(wcaId: string): Promise<any[]> {
		const response = await axios.get(`${this.BASE_URL}/persons/${encodeURIComponent(wcaId)}/results`, {
			timeout: 20000,
		});
		return Array.isArray(response.data) ? response.data : [];
	}

	/**
	 * When the competition's results were posted, or null if not yet.
	 *
	 * `/competitions/{id}` does not carry `results_posted_at`; the list endpoint
	 * does, and `q=<id>` narrows it to the competition. Throws on a network or
	 * HTTP error so the caller retries instead of reading "not posted".
	 */
	static async fetchResultsPostedAt(competitionId: string): Promise<string | null> {
		const response = await axios.get(`${this.BASE_URL}/competitions`, {
			params: { q: competitionId, per_page: 10 },
			timeout: 15000,
		});
		const match = (response.data || []).find((c: any) => c?.id === competitionId);
		return match?.results_posted_at || null;
	}

	/**
	 * Fetch all competitions a person attended
	 */
	static async fetchPersonCompetitions(wcaId: string): Promise<any[]> {
		try {
			const response = await axios.get(`${this.BASE_URL}/persons/${wcaId}/competitions`);
			return response.data || [];
		} catch (error) {
			console.error(`Failed to fetch WCA competitions for ${wcaId}:`, error.message);
			return [];
		}
	}

	/**
	 * Map round type IDs to readable names
	 */
	static getRoundName(roundTypeId: string): string {
		const roundNames: Record<string, string> = {
			'1': 'First Round',
			'2': 'Second Round',
			'3': 'Third Round',
			'f': 'Final',
			'c': 'Combined Final',
			'd': 'Combined First',
			'e': 'Combined Second',
		};
		return roundNames[roundTypeId] || roundTypeId;
	}
}
