import {CronJob} from 'cron';
import {getPrisma} from '../database';
import {logger} from './logger';
import {acquireRedisLock} from './redis';
import {isRefusal} from './zkt_federation_cache';
import {createRedisKey, RedisNamespace} from './redis';
import {sendPushToUser} from './push';
import {
	getWcaLiveData,
	fetchLiveRoundResults,
	fetchLiveRoundStates,
	formatRecordResult,
	WcaLiveRoundData,
	WcaLiveRoundResult,
} from './WcaLiveService';
import {matchWatchers, WatchedPerson} from './live_person_match';
import Notification from '../resources/notification_types/notification';
import WcaResultEnteredNotification from '../resources/notification_types/wca_result_entered';
import WcaRoundFinishedNotification from '../resources/notification_types/wca_round_finished';
import WcaFollowResultEnteredNotification from '../resources/notification_types/wca_follow_result_entered';
import WcaFollowRoundFinishedNotification from '../resources/notification_types/wca_follow_round_finished';
import {WcaApiService} from './WcaApiService';
import {isZktCompetitionId} from './ZktWcaAdapter';
import {judgedOnPhone, resultReadyToNotify} from './result_notify_ready';
import {createI18nInstance} from '../i18n_server';
import {archiveCompetition} from './CompetitionArchiveService';
import {isBaselinePending, settleBaseline} from './WcaNotificationState';
import {isPro, isProEnabled} from '../lib/pro';
import {SUPPORTED_LANGUAGES} from '../../shared/i18n_language';

const TICK_LOCK_TTL_MS = 55_000;
const LOCK_KEY = createRedisKey(RedisNamespace.WCA_WCIF, 'notifications_cron_lock');
const DAY_MS = 24 * 60 * 60 * 1000;

// A slow live source can hold a tick past its lock.
let running = false;
// Finished rounds whose notifications are all out, and competitions archived
// since their last round finished. Forgotten on a restart, which only costs one
// more read: what was sent is claimed in the database.
const settledRounds = new Set<string>();
const archivedCompetitions = new Set<string>();

export function initWcaCompetitionNotificationCronJob() {
	const job = new CronJob(
		'0 * * * * *', // Every 1 minute
		async () => {
			try {
				await runTick();
			} catch (err: any) {
				logger.error('[WcaNotify] tick crashed', {err: err?.message});
			}
		},
		null,
		true,
		'America/Los_Angeles',
	);
	logger.debug('[WcaNotify] cron initialized', {running: job.running});
}

async function runTick() {
	if (running) return;
	running = true;
	try {
		await runLockedTick();
	} finally {
		running = false;
	}
}

async function runLockedTick() {
	const lock = await acquireRedisLock(LOCK_KEY, TICK_LOCK_TTL_MS);
	if (!lock) {
		logger.info('[WcaNotify] tick skipped — busy');
		return;
	}

	try {
		const prisma = getPrisma();

		// Yesterday to two days ahead: a competition day starts and ends at
		// different moments around the world.
		const midnight = Math.floor(Date.now() / DAY_MS) * DAY_MS;
		const window = {start_date: {lte: new Date(midnight + 2 * DAY_MS)}, end_date: {gte: new Date(midnight - DAY_MS)}};

		const states = await prisma.wcaCompetitionNotificationState.findMany({
			where: window,
			include: {
				notified_rounds: true,
				user: {
					include: {
						settings: true,
					},
				},
			},
		});

		// Followed competitions count even when nobody here is registered. Their
		// dates come from the watch; one without a watch yet is not ruled out.
		const followed = (
			await prisma.competitionFollow.findMany({distinct: ['competition_id'], select: {competition_id: true}})
		).map((f) => f.competition_id);
		const watches = await prisma.competitionLifecycleWatch.findMany({
			where: {competition_id: {in: followed}},
			select: {competition_id: true, start_date: true, end_date: true},
		});
		const notNow = new Set(
			watches
				.filter((w) => w.start_date > window.start_date.lte || w.end_date < window.end_date.gte)
				.map((w) => w.competition_id)
		);

		// Group by competition
		const byComp = new Map<string, typeof states>();
		for (const s of states) {
			if (!byComp.has(s.competition_id)) byComp.set(s.competition_id, []);
			byComp.get(s.competition_id)!.push(s);
		}
		// Add followed competitions to the list (even if no state exists)
		for (const id of followed) {
			if (!notNow.has(id) && !byComp.has(id)) byComp.set(id, []);
		}

		if (byComp.size === 0) {
			logger.info('[WcaNotify] tick done', {states: 0, comps: 0, pushed: 0});
			return;
		}

		let totalPushed = 0;
		for (const [compId, compStates] of byComp) {
			try {
				totalPushed += await processCompetition(compId, compStates);
			} catch (err: any) {
				logger.warn('[WcaNotify] comp failed', {compId, err: err?.message});
			}
		}

		logger.info('[WcaNotify] tick done', {
			states: states.length,
			comps: byComp.size,
			pushed: totalPushed,
		});
	} finally {
		try {
			await (lock as any).release();
		} catch {
			// ignore
		}
	}
}

type StateRow = Awaited<ReturnType<typeof loadStates>>[number];
async function loadStates() {
	return getPrisma().wcaCompetitionNotificationState.findMany({
		include: {
			notified_rounds: true,
			user: {include: {settings: true}},
		},
	});
}

function getUserLocale({user}: {user: any}): string {
	const locale = user?.settings?.locale;
	return locale && (SUPPORTED_LANGUAGES as readonly string[]).includes(locale) ? locale : 'en';
}

async function processCompetition(compId: string, states: StateRow[]): Promise<number> {
	const liveData = await getWcaLiveData(compId).catch(() => null);
	if (!liveData || liveData.roundMap.length === 0) return 0;

	const prisma = getPrisma();
	const zkt = isZktCompetitionId(compId);
	const watch = await prisma.competitionLifecycleWatch.findUnique({
		where: {competition_id: compId},
		select: {name: true},
	});
	const compName = watch?.name || '';

	// A ZKT row carries only a name; the registration number that settles a
	// namesake is on the same person's lifecycle row.
	const registrants = new Map<string, number | null>();
	if (zkt && states.length > 0) {
		const rows = await prisma.competitionLifecycleState.findMany({
			where: {competition_id: compId, user_id: {in: states.map((s) => s.user_id)}},
			select: {user_id: true, registrant_id: true},
		});
		for (const r of rows) registrants.set(r.user_id, r.registrant_id);
	}
	const registeredPerson = (s: StateRow): WatchedPerson => ({
		wcaId: s.wca_id,
		registrantId: registrants.get(s.user_id),
		name: s.person_name,
	});
	const statesOf = matchWatchers(
		states.filter((s) => !isBaselinePending(s)),
		registeredPerson,
		liveData.competitors,
		zkt
	);

	// Followers for this competition (Pro feature): one competitor can have several.
	const follows = await prisma.competitionFollow.findMany({
		where: {competition_id: compId},
		include: {
			user: {include: {settings: true}},
			notified_rounds: true,
		},
	});
	const followedPerson = (f: FollowRow): WatchedPerson => ({
		wcaId: f.followed_wca_id,
		registrantId: f.followed_registrant_id,
		name: f.followed_name,
	});
	const followsOf = matchWatchers(
		follows.filter((f) => !isBaselinePending(f)),
		followedPerson,
		liveData.competitors,
		zkt
	);

	// Rows written while the live source was down take part from the next tick on.
	const settling = [
		...states.filter(isBaselinePending).map((s) =>
			settleBaseline(compId, registeredPerson(s), prisma.wcaCompetitionNotifiedRound, {state_id: s.id})
		),
		...follows.filter(isBaselinePending).map((f) =>
			settleBaseline(compId, followedPerson(f), prisma.competitionFollowNotifiedRound, {follow_id: f.id})
		),
	];
	for (const outcome of await Promise.allSettled(settling)) {
		if (outcome.status === 'rejected' && !isRefusal(outcome.reason)) {
			logger.warn('[WcaNotify] baseline still pending', {compId, err: outcome.reason?.message});
		}
	}

	// Max round number per event (for final detection)
	const maxRoundByEvent = new Map<string, number>();
	for (const rm of liveData.roundMap) {
		const m = rm.activityCode.match(/^(.+)-r(\d+)$/);
		if (!m) continue;
		const [, eventId, n] = m;
		maxRoundByEvent.set(eventId, Math.max(maxRoundByEvent.get(eventId) ?? 0, parseInt(n, 10)));
	}

	const roundStates = await fetchLiveRoundStates(compId, liveData.compId).catch(() => null);

	let pushed = 0;
	let allFinished = true;

	for (const rm of liveData.roundMap) {
		const roundKey = `${compId}|${rm.liveRoundId}`;
		const standing = roundStates?.[rm.liveRoundId];
		if (standing && !standing.finished) {
			settledRounds.delete(roundKey);
			allFinished = false;
			if (!standing.started) continue;
		}
		if (standing?.finished && settledRounds.has(roundKey)) continue;

		let round: WcaLiveRoundData | null;
		try {
			round = await fetchLiveRoundResults(rm.liveRoundId, compId);
		} catch (err: any) {
			if (!isRefusal(err)) {
				logger.warn('[WcaNotify] round fetch failed', {compId, liveRoundId: rm.liveRoundId, err: err?.message});
			}
			allFinished = false;
			continue;
		}
		if (!round) {
			allFinished = false;
			continue;
		}
		if (!round.finished) allFinished = false;

		const m = rm.activityCode.match(/^(.+)-r(\d+)$/);
		if (!m) continue;
		const [, eventId, roundNumStr] = m;
		const where: RoundRef = {
			competitionId: compId,
			competitionName: compName,
			eventId,
			eventName: WcaApiService.getShortEventName(eventId),
			roundNumber: parseInt(roundNumStr, 10),
		};
		const isFinal = maxRoundByEvent.get(eventId) === where.roundNumber;

		let settled = true;
		const attempt = async (what: string, userId: string, fn: () => Promise<boolean>) => {
			try {
				if (await fn()) pushed++;
			} catch (err: any) {
				settled = false;
				logger.warn(`[WcaNotify] ${what} failed`, {compId, userId, err: err?.message});
			}
		};

		for (const result of round.results) {
			const ready = resultReadyToNotify(result, round, zkt);
			// Judged on a phone card: the unofficial result push stands in for it.
			// Marked done without a push, so the round's end does not send it either.
			// A ZKT round carries the phone cards as `liveEntries` (ZktWcaAdapter), outside this type.
			const onPhone = zkt && judgedOnPhone(result, round as {liveEntries?: {personLiveId?: string}[]});
			// Whoever never turned up has a row without a ranking, and nothing to be told.
			const placed = round.finished && !!result.ranking;

			const mine = statesOf(result);
			for (const state of mine) {
				const done = state.notified_rounds.find((nr) => nr.activity_code === rm.activityCode);
				const claim = (field: NotifiedField) =>
					claimRound(prisma.wcaCompetitionNotifiedRound, {state_id: state.id}, rm.activityCode, field);

				if ((onPhone || ready) && !done?.result_notified) {
					await attempt('result push', state.user_id, async () => {
						if (!(await claim('result_notified')) || onPhone) return false;
						await sendResultEntered(state, where, result, round.numberOfAttempts);
						return true;
					});
				}
				if (placed && !done?.finish_notified) {
					await attempt('finish push', state.user_id, async () => {
						if (!(await claim('finish_notified'))) return false;
						await sendRoundFinished(state, where, result, isFinal);
						return true;
					});
				}
			}

			for (const follow of followsOf(result)) {
				// Someone following themselves already heard it as the competitor.
				if (mine.some((state) => state.user_id === follow.user_id)) continue;

				const done = follow.notified_rounds.find((nr) => nr.activity_code === rm.activityCode);
				const claim = (field: NotifiedField) =>
					claimRound(prisma.competitionFollowNotifiedRound, {follow_id: follow.id}, rm.activityCode, field);
				// Follow notifications are Pro. Without it a round is marked and not
				// sent, so a renewal brings back the next result and not all of these.
				const silent = isProEnabled() && !isPro(follow.user as any);

				if (ready && !done?.result_notified) {
					await attempt('follow result push', follow.user_id, async () => {
						if (!(await claim('result_notified')) || silent) return false;
						await sendFollowResultEntered(follow, where, result, round.numberOfAttempts);
						return true;
					});
				}
				if (placed && !done?.finish_notified) {
					await attempt('follow finish push', follow.user_id, async () => {
						if (!(await claim('finish_notified')) || silent) return false;
						await sendFollowRoundFinished(follow, where, result, isFinal);
						return true;
					});
				}
			}
		}

		if (round.finished && settled) settledRounds.add(roundKey);
	}

	// Every round is finished: keep a copy, also when nobody here was registered
	// (there may be followers only). Once, and again only after a round reopened.
	if (!allFinished) {
		archivedCompetitions.delete(compId);
	} else if (!archivedCompetitions.has(compId)) {
		archivedCompetitions.add(compId);
		archiveCompetition(compId)
			.catch((err: any) => ({success: false, error: err?.message}))
			.then((res) => {
				if (res.success) return;
				archivedCompetitions.delete(compId);
				logger.warn('[Archive] auto-archive failed', {compId, err: res.error});
			});
	}

	return pushed;
}

type NotifiedField = 'result_notified' | 'finish_notified';

/**
 * Take one notification for one person and round. True for exactly one caller,
 * whatever overlaps; the push comes after. A failure here sends nothing and is
 * tried again on the next tick, where marking after the push would repeat it.
 */
async function claimRound(
	table: {updateMany(args: any): Promise<{count: number}>; create(args: any): Promise<unknown>},
	owner: {state_id: string} | {follow_id: string},
	activityCode: string,
	field: NotifiedField
): Promise<boolean> {
	const {count} = await table.updateMany({
		where: {...owner, activity_code: activityCode, [field]: false},
		data: {[field]: true},
	});
	if (count > 0) return true;
	try {
		await table.create({data: {...owner, activity_code: activityCode, [field]: true}});
		return true;
	} catch (err: any) {
		if (err?.code === 'P2002') return false; // already taken
		throw err;
	}
}

interface RoundRef {
	competitionId: string;
	competitionName: string;
	eventId: string;
	eventName: string;
	roundNumber: number;
}

/** In-app row, then push. A failure in either is logged and never escapes. */
async function deliver(notif: Notification, title: string, body: string, where: RoundRef) {
	const userId = notif.input.user.id;
	const type = notif.notificationType();
	await notif.send().catch((err: any) => {
		logger.warn('[WcaNotify] notification row write failed', {userId, type, err: err?.message});
	});
	await sendPushToUser(userId, title, body, {
		type,
		competitionId: where.competitionId,
		eventId: where.eventId,
		roundNumber: String(where.roundNumber),
		link: `/competitions/${where.competitionId}/wca-live/${where.eventId}/${where.roundNumber}`,
	}).catch((err: any) => {
		logger.warn('[WcaNotify] push failed', {userId, type, err: err?.message});
	});
}

function resultText(result: WcaLiveRoundResult, eventId: string, numberOfAttempts: number, locale: string): string {
	const i18n = createI18nInstance(locale);
	const single = formatRecordResult(result.best, eventId, false);
	return numberOfAttempts === 1 || !(result.average > 0)
		? (i18n.t('my_schedule.notif_result_body_single_only', {single}) as string)
		: (i18n.t('my_schedule.notif_result_body_avg_single', {
				avg: formatRecordResult(result.average, eventId, true),
				single,
			}) as string);
}

const recipient = (user: any) => ({user, triggeringUser: user, sendEmail: false});

async function sendResultEntered(state: StateRow, where: RoundRef, result: WcaLiveRoundResult, numberOfAttempts: number) {
	const locale = getUserLocale(state);
	const body = resultText(result, where.eventId, numberOfAttempts, locale);
	const notif = new WcaResultEnteredNotification(recipient(state.user), {...where, resultText: body, locale});
	await deliver(notif, notif.subject(), body, where);
}

const standingOf = (result: WcaLiveRoundResult, isFinal: boolean) => ({
	ranking: result.ranking ?? 0,
	advancing: result.advancing,
	advancingQuestionable: result.advancingQuestionable,
	isFinal,
});

async function sendRoundFinished(state: StateRow, where: RoundRef, result: WcaLiveRoundResult, isFinal: boolean) {
	const notif = new WcaRoundFinishedNotification(recipient(state.user), {
		...where,
		...standingOf(result, isFinal),
		locale: getUserLocale(state),
	});
	await deliver(notif, notif.subject(), notif.inAppMessage(), where);
}

// ===== Follower (Pro) notifications =====

type FollowRow = Awaited<ReturnType<typeof loadFollows>>[number];
async function loadFollows() {
	return getPrisma().competitionFollow.findMany({
		include: {user: {include: {settings: true}}, notified_rounds: true},
	});
}

async function sendFollowResultEntered(follow: FollowRow, where: RoundRef, result: WcaLiveRoundResult, numberOfAttempts: number) {
	const locale = getUserLocale(follow);
	const notif = new WcaFollowResultEnteredNotification(recipient(follow.user), {
		...where,
		resultText: resultText(result, where.eventId, numberOfAttempts, locale),
		followedName: follow.followed_name,
		locale,
	});
	await deliver(notif, notif.subject(), notif.inAppMessage(), where);
}

async function sendFollowRoundFinished(follow: FollowRow, where: RoundRef, result: WcaLiveRoundResult, isFinal: boolean) {
	const notif = new WcaFollowRoundFinishedNotification(recipient(follow.user), {
		...where,
		...standingOf(result, isFinal),
		followedName: follow.followed_name,
		locale: getUserLocale(follow),
	});
	await deliver(notif, notif.subject(), notif.inAppMessage(), where);
}
