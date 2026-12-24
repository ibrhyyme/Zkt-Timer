import {getPrisma} from '../database';
import {logger} from './logger';
import {getWcaLiveData, fetchLiveRoundResults, fetchLiveRoundStates} from './WcaLiveService';
import {ensureWatches} from './CompetitionLifecycleDiscovery';
import {matchWatchers, WatchedPerson} from './live_person_match';
import {resultReadyToNotify} from './result_notify_ready';
import {isZktCompetitionId} from './ZktWcaAdapter';

const DAY_MS = 24 * 60 * 60 * 1000;
// How long a competition's notification rows outlive it.
const KEEP_AFTER_END_MS = 7 * DAY_MS;
// A follow of a competition whose dates cannot be read anywhere any more.
const KEEP_UNKNOWN_MS = 60 * DAY_MS;

interface KnownRound {
	activity_code: string;
	result_notified: boolean;
	finish_notified: boolean;
}

/**
 * What already happened to one person at a competition. Stored with the row that
 * starts watching them, so the cron does not announce old results as news.
 *
 * Only their own rounds count: marking a round because somebody else has a
 * result in it, or because the other day's round of a day-split event is over,
 * would swallow the news still to come.
 *
 * Throws when the live source does not answer.
 */
async function roundsAlreadyKnown(competitionId: string, person: WatchedPerson): Promise<KnownRound[]> {
	const liveData = await getWcaLiveData(competitionId);
	if (!liveData) return [];

	const zkt = isZktCompetitionId(competitionId);
	const isTheirs = matchWatchers([person], (p) => p, liveData.competitors, zkt);
	const states = await fetchLiveRoundStates(competitionId, liveData.compId).catch(() => null);

	const known = new Map<string, KnownRound>();
	await Promise.all(
		liveData.roundMap.map(async ({activityCode, liveRoundId}) => {
			if (states?.[liveRoundId] && !states[liveRoundId].started) return;
			const round = await fetchLiveRoundResults(liveRoundId, competitionId);
			const result = round?.results.find((r) => isTheirs(r).length > 0);
			if (!result) return;
			const result_notified = resultReadyToNotify(result, round, zkt);
			const finish_notified = round.finished;
			if (result_notified || finish_notified) {
				known.set(activityCode, {activity_code: activityCode, result_notified, finish_notified});
			}
		})
	);
	return [...known.values()];
}

/**
 * Stands in for the known rounds of a row written while the live source was
 * down. The person hears nothing until the cron has read what is already in.
 */
const PENDING = 'baseline-pending';

export const isBaselinePending = (row: {notified_rounds: {activity_code: string}[]}): boolean =>
	row.notified_rounds.some((r) => r.activity_code === PENDING);

/** The rounds to store with a row that starts watching someone. */
export async function baselineRounds(competitionId: string, person: WatchedPerson): Promise<KnownRound[]> {
	try {
		return await roundsAlreadyKnown(competitionId, person);
	} catch (err: any) {
		logger.warn('[WcaNotify] live source down, baseline left to the cron', {competitionId, err: err?.message});
		return [{activity_code: PENDING, result_notified: true, finish_notified: true}];
	}
}

/** Read what a pending row is missing. Throws while the live source is still down. */
export async function settleBaseline(
	competitionId: string,
	person: WatchedPerson,
	table: {createMany(args: any): Promise<unknown>; deleteMany(args: any): Promise<unknown>},
	owner: {state_id: string} | {follow_id: string}
): Promise<void> {
	const known = await roundsAlreadyKnown(competitionId, person);
	await table.createMany({data: known.map((k) => ({...owner, ...k})), skipDuplicates: true});
	await table.deleteMany({where: {...owner, activity_code: PENDING}});
}

/**
 * Start notifying an accepted registrant about their results. Called
 * fire-and-forget whenever they open the competition page; one row per person
 * and competition. The row and the results that are already in are written
 * together, so the cron never sees one without the other.
 */
export async function ensureNotificationState(
	userId: string,
	competitionId: string,
	person: WatchedPerson,
	scheduleStartDate: string, // ISO date, e.g. "2026-04-11"
	numberOfDays: number
): Promise<void> {
	const prisma = getPrisma();

	const startDate = new Date(scheduleStartDate);
	if (isNaN(startDate.getTime())) {
		logger.warn('[WcaNotify] invalid scheduleStartDate', {competitionId, scheduleStartDate});
		return;
	}
	const endDate = new Date(startDate.getTime() + Math.max(0, numberOfDays - 1) * DAY_MS);

	// Over: nothing left to notify. The last day still runs for a while somewhere.
	if (endDate.getTime() < Date.now() - 2 * DAY_MS) return;

	const existing = await prisma.wcaCompetitionNotificationState.findUnique({
		where: {user_id_competition_id: {user_id: userId, competition_id: competitionId}},
		select: {id: true},
	});
	if (existing) return;

	try {
		// Not started anywhere in the world yet: nothing to ask the live source for.
		const upcoming = startDate.getTime() - DAY_MS > Date.now();
		const known = upcoming ? [] : await baselineRounds(competitionId, person);
		await prisma.wcaCompetitionNotificationState.create({
			data: {
				user_id: userId,
				competition_id: competitionId,
				wca_id: person.wcaId || '',
				person_name: person.name,
				start_date: startDate,
				end_date: endDate,
				notified_rounds: {create: known},
			},
		});
		logger.info('[WcaNotify] state created', {userId, competitionId});
	} catch (err: any) {
		// Two page views at once: the other one wrote the row.
		if (err?.code !== 'P2002') {
			logger.warn('[WcaNotify] ensureNotificationState failed', {userId, competitionId, err: err?.message});
		}
	}
}

/**
 * Drop the result notification rows and follows of competitions that ended over
 * a week ago. A follow of a competition months ahead stays however old it is:
 * its age says nothing about when the competition is.
 */
export async function cleanupEndedCompetitions(now = Date.now()): Promise<{states: number; follows: number}> {
	const prisma = getPrisma();
	const endedBefore = new Date(now - KEEP_AFTER_END_MS);

	const states = await prisma.wcaCompetitionNotificationState.deleteMany({where: {end_date: {lt: endedBefore}}});

	const followed = (
		await prisma.competitionFollow.findMany({distinct: ['competition_id'], select: {competition_id: true}})
	).map((f) => f.competition_id);
	const archives = await prisma.archivedWcaCompetition.findMany({
		where: {id: {in: followed}},
		select: {id: true, end_date: true},
	});
	// The watch follows a changed date, the archived copy may not.
	const endOf = new Map(archives.map((a) => [a.id, a.end_date]));
	for (const [id, watch] of await ensureWatches(followed)) endOf.set(id, watch.end_date);

	const over = followed.filter((id) => endOf.has(id) && endOf.get(id) < endedBefore);
	const unknown = followed.filter((id) => !endOf.has(id));
	const follows = await prisma.competitionFollow.deleteMany({
		where: {
			OR: [
				{competition_id: {in: over}},
				{competition_id: {in: unknown}, created_at: {lt: new Date(now - KEEP_UNKNOWN_MS)}},
			],
		},
	});
	return {states: states.count, follows: follows.count};
}
