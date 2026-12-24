import {CronJob} from 'cron';
import {getPrisma} from '../database';
import {logger} from './logger';
import {acquireRedisLock, createRedisKey, RedisNamespace} from './redis';
import {sendPushToUser} from './push';
import {WcaApiService} from './WcaApiService';
import {isZktCompetitionId} from './ZktWcaAdapter';
import {acceptedPersons, dateInTimeZone, wcifDates, zktWcifStatus} from './CompetitionLifecycle';
import {ensureWatches, readWcifForBackground, upsertWatchFromWcif} from './CompetitionLifecycleDiscovery';
import type {WatchedPerson} from './live_person_match';
import type {WcifPerson} from './WcifTransformer';
import Notification from '../resources/notification_types/notification';
import WcaCompetitionCountdownNotification from '../resources/notification_types/wca_competition_countdown';
import WcaFollowCountdownNotification from '../resources/notification_types/wca_follow_countdown';
import {isPro, isProEnabled} from '../lib/pro';
import {SUPPORTED_LANGUAGES} from '../../shared/i18n_language';

const TICK_LOCK_TTL_MS = 55 * 60 * 1000; // under the gap between the two runs
const LOCK_KEY = createRedisKey(RedisNamespace.WCA_WCIF, 'countdown_cron_lock');
const DAYS_BEFORE = [7, 3, 1];
const DAY_MS = 24 * 60 * 60 * 1000;

export function initWcaCompetitionCountdownCronJob() {
	// Every day at 09:00 Los Angeles, 19:00 in Turkey. The run an hour later sends
	// only what a restart or a failed read left out.
	const job = new CronJob(
		'0 0 9,10 * * *',
		async () => {
			try {
				await runTick();
			} catch (err: any) {
				logger.error('[WcaCountdown] tick crashed', {err: err?.message});
			}
		},
		null,
		true,
		'America/Los_Angeles',
	);
	logger.debug('[WcaCountdown] cron initialized', {running: job.running});
}

/** Whole days from today to a stored date, both read as UTC calendar days. */
function daysUntil(date: Date): number {
	return Math.floor(date.getTime() / DAY_MS) - Math.floor(Date.now() / DAY_MS);
}

async function runTick() {
	const lock = await acquireRedisLock(LOCK_KEY, TICK_LOCK_TTL_MS);
	if (!lock) {
		logger.info('[WcaCountdown] tick skipped, busy');
		return;
	}

	try {
		const prisma = getPrisma();
		const states = await prisma.wcaCompetitionNotificationState.findMany({
			distinct: ['competition_id'],
			select: {competition_id: true},
		});
		const follows = await prisma.competitionFollow.findMany({
			distinct: ['competition_id'],
			select: {competition_id: true},
		});
		const ids = [...new Set([...states, ...follows].map((r) => r.competition_id))];

		let pushed = 0;
		for (const [competitionId, watch] of await ensureWatches(ids)) {
			try {
				await syncStateDates(competitionId, watch);
				if (DAYS_BEFORE.includes(daysUntil(watch.start_date))) {
					pushed += await remindCompetition(competitionId, watch);
				}
			} catch (err: any) {
				logger.warn('[WcaCountdown] competition failed', {competitionId, err: err?.message});
			}
		}
		logger.info('[WcaCountdown] tick done', {competitions: ids.length, pushed});
	} finally {
		try {
			await (lock as any).release();
		} catch {
			// ignore
		}
	}
}

/** A postponed competition: its rows carry the dates of the day they were written. */
async function syncStateDates(competitionId: string, {start_date, end_date}: {start_date: Date; end_date: Date}) {
	await getPrisma().wcaCompetitionNotificationState.updateMany({
		where: {
			competition_id: competitionId,
			OR: [{start_date: {not: start_date}}, {end_date: {not: end_date}}],
		},
		data: {start_date, end_date},
	});
}

async function remindCompetition(competitionId: string, watch: {name: string; start_date: Date}): Promise<number> {
	const prisma = getPrisma();

	// The watch can be hours old. Without a WCIF the reminder still goes out, just
	// without the start time.
	const wcif = await readWcifForBackground(competitionId);
	const dates = wcif && wcifDates(wcif);
	const days = daysUntil(dates?.start ?? watch.start_date);
	if (dates) {
		const fresh = await upsertWatchFromWcif(competitionId, wcif);
		if (fresh) await syncStateDates(competitionId, fresh);
	}
	if (!DAYS_BEFORE.includes(days)) return 0;
	if (await isCancelled(competitionId, wcif)) return 0;

	const competitionName = wcif?.name || watch.name || competitionId;
	const startTime = firstStartTime(wcif) || undefined;
	const persons = acceptedPersons(wcif);
	const lifecycle = await prisma.competitionLifecycleState.findMany({
		where: {competition_id: competitionId},
		select: {user_id: true, registrant_id: true},
	});
	const registrants = new Map(lifecycle.map((r) => [r.user_id, r.registrant_id]));

	let pushed = 0;
	const attempt = async (userId: string, fn: () => Promise<void>) => {
		try {
			await fn();
			pushed++;
		} catch (err: any) {
			// P2002: another run took it.
			if (err?.code !== 'P2002') logger.warn('[WcaCountdown] reminder failed', {competitionId, userId, err: err?.message});
		}
	};

	// Each reminder is claimed first and sent after: a tick that dies halfway must
	// not send it again an hour later.
	const states = await prisma.wcaCompetitionNotificationState.findMany({
		where: {competition_id: competitionId},
		include: {notified_countdowns: true, user: {include: {settings: true}}},
	});
	for (const state of states) {
		if (state.notified_countdowns.some((n) => n.days_before === days)) continue;
		const person = {wcaId: state.wca_id, registrantId: registrants.get(state.user_id), name: state.person_name};
		if (!isRegistered(persons, person)) continue;

		await attempt(state.user_id, async () => {
			await prisma.wcaCompetitionCountdownNotified.create({data: {state_id: state.id, days_before: days}});
			await deliver(
				new WcaCompetitionCountdownNotification(recipient(state.user), {
					competitionId,
					competitionName,
					daysBefore: days,
					startTime,
					locale: getUserLocale(state),
				}),
				competitionId,
				days
			);
		});
	}

	// Followers (Pro): one reminder per user, however many people they follow there.
	const follows = await prisma.competitionFollow.findMany({
		where: {competition_id: competitionId},
		include: {notified_countdowns: true, user: {include: {settings: true}}},
		orderBy: {created_at: 'asc'},
	});
	for (const userId of new Set(follows.map((f) => f.user_id))) {
		const theirs = follows.filter((f) => f.user_id === userId);
		if (isProEnabled() && !isPro(theirs[0].user as any)) continue;
		if (theirs.some((f) => f.notified_countdowns.some((n) => n.days_before === days))) continue;
		const coming = theirs.filter((f) =>
			isRegistered(persons, {wcaId: f.followed_wca_id, registrantId: f.followed_registrant_id, name: f.followed_name})
		);
		if (coming.length === 0) continue;

		await attempt(userId, async () => {
			await prisma.competitionFollowCountdownNotified.create({data: {follow_id: theirs[0].id, days_before: days}});
			await deliver(
				new WcaFollowCountdownNotification(recipient(theirs[0].user), {
					competitionId,
					competitionName,
					daysBefore: days,
					followedCount: coming.length,
					locale: getUserLocale(theirs[0]),
				}),
				competitionId,
				days
			);
		});
	}
	return pushed;
}

async function isCancelled(competitionId: string, wcif: any): Promise<boolean> {
	if (isZktCompetitionId(competitionId)) return zktWcifStatus(wcif) === 'CANCELLED';
	const info = await WcaApiService.fetchCompetitionInfo(competitionId).catch(() => null);
	return !!info?.cancelled_at;
}

/** Still on the accepted list. An empty list is an unread WCIF, not everyone withdrawing. */
function isRegistered(persons: WcifPerson[], {wcaId, registrantId, name}: WatchedPerson): boolean {
	if (persons.length === 0) return true;
	return persons.some((p) =>
		registrantId != null ? p.registrantId === registrantId : wcaId ? p.wcaId === wcaId : p.name === name
	);
}

const recipient = (user: any) => ({user, triggeringUser: user, sendEmail: false});

/** In-app row, then push. A failure in either is logged and never escapes. */
async function deliver(notif: Notification, competitionId: string, days: number) {
	const userId = notif.input.user.id;
	const type = notif.notificationType();
	await notif.send().catch((err: any) => {
		logger.warn('[WcaCountdown] notification row write failed', {userId, competitionId, err: err?.message});
	});
	await sendPushToUser(userId, notif.subject(), notif.inAppMessage(), {
		type,
		competitionId,
		daysBefore: String(days),
		link: `/competitions/${competitionId}`,
	}).catch((err: any) => {
		logger.warn('[WcaCountdown] push failed', {userId, competitionId, err: err?.message});
	});
}

function getUserLocale(state: {user?: any}): string {
	const locale = state.user?.settings?.locale;
	return locale && (SUPPORTED_LANGUAGES as readonly string[]).includes(locale) ? locale : 'en';
}

/** When the first day starts, "HH:mm" on the venue's own clock. */
function firstStartTime(wcif: any): string | null {
	const startDate = wcif?.schedule?.startDate;
	let earliest: {ms: number; timezone: string} | null = null;

	for (const venue of wcif?.schedule?.venues || []) {
		const timezone = typeof venue.timezone === 'string' && venue.timezone ? venue.timezone : 'UTC';
		for (const activity of (venue.rooms || []).flatMap((room: any) => room.activities || [])) {
			const ms = new Date(activity?.startTime).getTime();
			if (isNaN(ms) || (earliest && ms >= earliest.ms)) continue;
			// The venue's calendar day: the first morning in Australia is still the
			// day before in UTC.
			if (dateInTimeZone(new Date(ms), timezone) !== startDate) continue;
			earliest = {ms, timezone};
		}
	}
	if (!earliest) return null;
	return new Intl.DateTimeFormat('en-GB', {
		timeZone: earliest.timezone,
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
	}).format(new Date(earliest.ms));
}
