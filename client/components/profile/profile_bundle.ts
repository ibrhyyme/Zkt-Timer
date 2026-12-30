import { gql } from '@apollo/client';
import { gqlQuery } from '../api';
import { PROFILE_FRAGMENT } from '../../util/graphql/fragments';
import { Image, Profile as ProfileSchema, PublicUserAccount, TopAverage, TopSolve } from '../../@types/generated/graphql';
import type { ZktResultsData } from './zkt_results/ZktResults';
import { loadBattleCard } from './battle_rating/battle_card_data';

export interface IProfileData {
	user: PublicUserAccount;
	profile: ProfileSchema;
	pfpImage?: Image;
	headerImage?: Image;
	pbs: {
		[key: string]: {
			single?: TopSolve;
			average?: TopAverage;
		};
	};
}

export async function getProfileData(username: string): Promise<IProfileData> {
	const query = gql`
		${PROFILE_FRAGMENT}
		query Query($username: String) {
			profile(username: $username) {
				...ProfileFragment
			}
		}
	`;

	const result = await gqlQuery<{ profile: ProfileSchema }>(query, {
		username,
	} as any);

	// For cube_type='wca' bucket, subset is required — PB records without subset
	// are orphans from the old system and should not appear in the profile list.
	const topSolves = (result.data.profile.top_solves || []).filter(
		(ts) => !(ts.solve?.cube_type === 'wca' && !ts.solve?.scramble_subset)
	);
	const topAverages = (result.data.profile.top_averages || []).filter(
		(ta) => !(ta.cube_type === 'wca' && !ta.scramble_subset)
	);

	// Keyed on the BUCKET — (cube_type, scramble_subset) — not on cube_type alone.
	// Keying on the type collapsed every subset of the same puzzle into one slot,
	// so publishing six records showed three: each new subset overwrote the last.
	// An average also used to be dropped unless a single existed in the same
	// bucket, which silently hid average-only records.
	const pbs = {};
	const bucketKey = (cubeType: string, subset?: string | null) => `${cubeType}::${subset ?? ''}`;

	for (const topSolve of topSolves) {
		const solve = topSolve.solve;
		const key = bucketKey(solve.cube_type, solve.scramble_subset);
		if (!pbs[key]) {
			pbs[key] = {};
		}
		pbs[key].single = topSolve;
	}

	for (const topAverage of topAverages) {
		const key = bucketKey(topAverage.cube_type, topAverage.scramble_subset);
		if (!pbs[key]) {
			pbs[key] = {};
		}
		pbs[key].average = topAverage;
	}

	return {
		user: result.data.profile.user,
		profile: result.data.profile,
		pfpImage: result.data.profile.pfp_image,
		headerImage: result.data.profile.header_image,
		pbs,
	};
}

/**
 * Everything the profile page draws on its first paint: the profile itself plus the WCA and ZKT
 * summaries and records, and (warmed into its own cache) the battle card. The page used to draw
 * after the profile alone and then push those cards in from above as each answer came back, a
 * second redraw that felt like a reload. Now it is drawn once, when the bundle is complete.
 */
export interface ProfileBundle {
	profileData: IProfileData;
	wcaRecords: any[];
	wcaIntegration: any;
	zktProfile: any;
	/** undefined while loading, null when hidden, not linked or unavailable. */
	zktResultsData: ZktResultsData | null | undefined;
	at: number;
}

/** Who is looking, for the battle card: the score between the two is asked only when they can challenge. */
export interface BattleViewer {
	open: boolean;
	viewerId: string | null;
}

/**
 * A bundle this young is shown without asking again. Older ones are shown at once too, and
 * refreshed behind the page.
 */
export const PROFILE_FRESH_MS = 10 * 1000;

/**
 * How long the first paint waits for the cards once the profile is in. A federation that does
 * not answer must not hold the page: past this the page draws and the cards follow.
 */
const CARDS_WAIT_MS = 1200;

const bundles = new Map<string, ProfileBundle>();
const inFlight = new Map<string, {first: Promise<ProfileBundle>; settled: Promise<ProfileBundle>}>();

export function cachedProfileBundle(username: string): ProfileBundle | undefined {
	return username ? bundles.get(username) : undefined;
}

/** The page writes back what it shows (a new cover), keeping the load time. */
export function saveProfileBundle(username: string, next: Omit<ProfileBundle, 'at'>): void {
	const current = bundles.get(username);
	if (!current) return;
	bundles.set(username, {...next, at: current.at});
}

export function canChallengeOnProfile(viewer: BattleViewer | null, user: {id?: string; username?: string}): boolean {
	return !!viewer?.open && !!viewer.viewerId && viewer.viewerId !== user?.id && !!user?.username;
}

async function fetchWca(userId: string): Promise<{wcaRecords: any[]; wcaIntegration: any}> {
	try {
		const query = gql`
			query WcaRecords($userId: String) {
				wcaRecords(userId: $userId) {
					id
					wca_event
					single_record
					average_record
					single_world_rank
					average_world_rank
					single_country_rank
					average_country_rank
					published
				}
				publicWcaProfile(userId: $userId) {
					wca_id
					wca_country_iso2
					wca_competition_count
					wca_medal_gold
					wca_medal_silver
					wca_medal_bronze
					wca_record_nr
					wca_record_cr
					wca_record_wr
					wca_show_competitions
					wca_show_medals
					wca_show_records
					wca_show_rank
					wca_show_results
					best_world_rank
					best_world_rank_event
				}
			}
		`;

		const res = await gqlQuery(query, { userId });
		return {
			wcaRecords: (res.data as any).wcaRecords || [],
			// WCA summary metadata is independent of published records — driven by
			// visibility toggles, not by whether any event is published.
			wcaIntegration: (res.data as any).publicWcaProfile || null,
		};
	} catch (error) {
		console.error('Failed to load WCA records:', error);
		return {wcaRecords: [], wcaIntegration: null};
	}
}

async function fetchZktResults(userId: string): Promise<ZktResultsData | null> {
	try {
		const query = gql`
			query PublicZktResults($userId: String) {
				publicZktResults(userId: $userId) {
					events {
						eventId
						rows {
							competitionId
							competitionName
							date
							roundLabel
							roundNumber
							isFinal
							ranking
							single
							average
							singleTag
							averageTag
							bestAo5
							solves {
								text
								trimmed
							}
							chances {
								chance
								single
								average
								counting
								noShow
								solves {
									text
									trimmed
								}
							}
						}
					}
				}
			}
		`;
		const res = await gqlQuery(query, {userId});
		return (res.data as any)?.publicZktResults || null;
	} catch (error) {
		// The federation being unreachable leaves the tab out, as if hidden.
		return null;
	}
}

async function fetchZktProfile(userId: string): Promise<any> {
	try {
		// The federation counterpart of the WCA summary. Read live from the federation
		// through our server, so it is fetched separately rather than served from the
		// profile payload.
		const query = gql`
			query PublicZktProfile($userId: String) {
				publicZktProfile(userId: $userId) {
					zkt_id
					zkt_name
					zkt_avatar_url
					zkt_country_iso2
					zkt_competition_count
					zkt_medal_gold
					zkt_medal_silver
					zkt_medal_bronze
					zkt_record_count
					zkt_personal_bests {
						event_id
						single
						average
						single_rank {
							rank
							total
						}
						average_rank {
							rank
							total
						}
					}
					zkt_show_competitions
					zkt_show_medals
					zkt_show_records
					zkt_show_pbs
					zkt_show_rank
					zkt_show_results
					zkt_best_rank
					zkt_best_rank_event
				}
			}
		`;
		const res = await gqlQuery(query, {userId});
		return (res.data as any)?.publicZktProfile || null;
	} catch (error) {
		// No linked ZKT account is the normal empty case, not a failure.
		return null;
	}
}

/** The WCA results tab, per WCA ID, kept for the visit: a history changes only after a competition. */
const wcaResultsCache = new Map<string, any[]>();

export function cachedWcaResults(wcaId: string): any[] | undefined {
	return wcaResultsCache.get(wcaId);
}

export async function fetchWcaResults(wcaId: string): Promise<any[]> {
	try {
		const resultsQuery = gql`
			query WcaResults($wcaId: String!) {
				wcaResults(wcaId: $wcaId) {
					competition_id
					competition_name
					competition_date
					event_id
					round_type_id
					pos
					best
					average
					attempts
					regional_single_record
					regional_average_record
				}
			}
		`;
		const res = await gqlQuery(resultsQuery, { wcaId });
		const rows = (res.data as any).wcaResults || [];
		wcaResultsCache.set(wcaId, rows);
		return rows;
	} catch (error) {
		console.error('Failed to load WCA results:', error);
		return [];
	}
}

/**
 * Loads a profile's bundle; one request set per username at a time. `first` is what the first
 * paint shows: the profile with its cards, or the profile alone when the cards are slower than
 * CARDS_WAIT_MS. `settled` is the complete bundle, also stored for the next visit; it adds the ZKT
 * results, a tab's content asked only after the ZKT profile says there is one, which the first
 * paint does not wait for. `seed` is the profile the server already rendered with.
 */
export function loadProfileBundle(
	username: string,
	viewer: BattleViewer | null,
	seed?: IProfileData
): {first: Promise<ProfileBundle>; settled: Promise<ProfileBundle>} {
	const pending = inFlight.get(username);
	if (pending) return pending;

	const profileP = seed ? Promise.resolve(seed) : getProfileData(username);
	const withCards = profileP.then(async (profileData): Promise<ProfileBundle> => {
		const user = profileData.user;
		const [wca, zktProfile] = await Promise.all([
			fetchWca(user.id),
			fetchZktProfile(user.id),
			viewer?.open ? loadBattleCard(user.id, canChallengeOnProfile(viewer, user)) : null,
		]);
		return {profileData, ...wca, zktProfile, zktResultsData: undefined, at: 0};
	});
	const settled = withCards.then(async (cards) => {
		const zkt = cards.zktProfile;
		const zktResultsData =
			zkt?.zkt_id && zkt.zkt_show_results !== false ? await fetchZktResults(cards.profileData.user.id) : null;
		const bundle: ProfileBundle = {...cards, zktResultsData, at: Date.now()};
		bundles.set(username, bundle);
		return bundle;
	});
	const first = profileP.then((profileData) =>
		Promise.race([
			withCards,
			new Promise<ProfileBundle>((resolve) =>
				setTimeout(
					() =>
						resolve({
							profileData,
							wcaRecords: [],
							wcaIntegration: null,
							zktProfile: null,
							zktResultsData: undefined,
							at: 0,
						}),
					CARDS_WAIT_MS
				)
			),
		])
	);

	// A caller may read only one of the two: a failed profile must not come up as an unhandled
	// rejection of the other. Whoever does read it still gets the error.
	first.catch(() => {});
	settled.catch(() => {});

	const entry = {first, settled};
	inFlight.set(username, entry);
	const clear = () => {
		if (inFlight.get(username) === entry) inFlight.delete(username);
	};
	settled.then(clear, clear);
	return entry;
}

/**
 * Warms a profile before it is opened (the account menu, for the viewer's own profile), so the
 * click lands on a drawn page instead of a spinner.
 */
export function preloadProfile(username: string, viewer: BattleViewer | null): void {
	if (!username) return;
	const cached = bundles.get(username);
	if (cached && Date.now() - cached.at < PROFILE_FRESH_MS) return;
	loadProfileBundle(username, viewer);
}
