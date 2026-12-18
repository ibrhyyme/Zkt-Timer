import {CronJob} from 'cron';
import {logger} from './logger';
import {initSiteMapGeneration} from './sitemap';
import {scheduleIndexNowSubmission} from './indexnow';
import {getPrisma} from '../database';
import {sendPushToUser} from './push';
import {initWcaCompetitionNotificationCronJob} from './cron_wca_notifications';
import {initWcaCompetitionCountdownCronJob} from './cron_wca_countdown';
import {initCompetitionLifecycleCronJob} from './cron_competition_lifecycle';
import {initZktAnnouncementCronJob} from './cron_zkt_announcements';
import {initWcaRecordRadarCronJob} from './cron_wca_records';
import {initWcaBackfillCronJob} from './cron_wca_backfill';
import {initZktBackfillCronJob} from './cron_zkt_backfill';
import {initZktRegistrationNotifyCronJob} from './cron_zkt_registration_notify';
import {initZktJudgeProgressCronJob} from './cron_zkt_judge_progress';
import {initCompetitionProGiftCronJob} from './cron_competition_pro_gift';
import {initWcaProGiftCronJob} from './cron_wca_pro_gift';
import {initSignupDigestCronJob} from './cron_signup_digest';
import {initEmailLogRetentionCronJob} from './cron_email_log_retention';
import {initLogRetentionCronJob} from './cron_log_retention';
import {initMessageRetentionCronJob} from './cron_message_retention';
import {freezeOldArchives} from './CompetitionArchiveService';
import {getBucketEventKey, WARMUP_SOLVE_RETENTION_DAYS} from '../../shared/solve';
import {rollupDailyActivity} from './activity_rollup';

const CUBE_NAMES: Record<string, string> = {
	'222': '2x2', '333': '3x3', '444': '4x4', '555': '5x5',
	'666': '6x6', '777': '7x7', 'sq1': 'Square-1', 'pyram': 'Pyraminx',
	'clock': 'Clock', 'skewb': 'Skewb', 'minx': 'Megaminx',
	'333mirror': '3x3 Mirror', '222oh': '2x2 OH', '333oh': '3x3 OH',
	'333bl': '3x3 Blind', 'other': 'Other',
};

export function initCronJobs() {
	initSiteMapGenerationCronJob();
	scheduleIndexNowSubmission();
	initUnverifiedAccountCleanupCronJob();
	initAuthArtifactCleanupCronJob();
	initDailyGoalReminderCronJob();
	initProPremiumExpiryCronJob();
	initWcaCompetitionNotificationCronJob();
	initWcaCompetitionCountdownCronJob();
	initCompetitionLifecycleCronJob();
	initZktAnnouncementCronJob();
	initWcaRecordRadarCronJob();
	initWcaBackfillCronJob();
	initZktBackfillCronJob();
	initZktRegistrationNotifyCronJob();
	initZktJudgeProgressCronJob();
	initCompetitionProGiftCronJob();
	initWcaProGiftCronJob();
	initSignupDigestCronJob();
	initCompetitionFollowCleanupCronJob();
	initArchiveFreezeCronJob();
	initActivityRollupCronJob();
	initActivityHeartbeatCleanupCronJob();
	initClientCrashRetentionCronJob();
	initWarmupSolveCleanupCronJob();
	initMessageRetentionCronJob();
	initEmailLogRetentionCronJob();
	initLogRetentionCronJob();
}

function initClientCrashRetentionCronJob() {
	// Her gun 03:50 LA: 90 gundur gorulmeyen hata gruplarini sil (kullanici satirlari cascade
	// ile gider). Gizlilik metnindeki 90 gun sozu buna dayanir (privacy.section_3_item_10).
	const job = new CronJob(
		'0 50 3 * * *',
		async () => {
			try {
				const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
				const result = await getPrisma().clientCrashGroup.deleteMany({where: {last_seen_at: {lt: cutoff}}});
				if (result.count > 0) {
					logger.info(`[ClientCrashRetention] Deleted ${result.count} old crash group(s)`);
				}
			} catch (e) {
				logger.error('[ClientCrashRetention] cron failed', {error: e});
			}
		},
		null,
		true,
		'America/Los_Angeles'
	);
	logger.debug('Initiated cron job for client crash retention.', {running: job.running});
}

async function runActivityRollup(): Promise<void> {
	try {
		const rows = await rollupDailyActivity();
		if (rows > 0) logger.info(`[ActivityRollup] Wrote ${rows} member-day row(s)`);
	} catch (e) {
		logger.error('[ActivityRollup] failed', {error: e});
	}
}

function initActivityRollupCronJob() {
	// Daily 00:05 Istanbul: yesterday's heartbeats into user_daily_activity, which the
	// admin activity report reads for every finished day. Once after boot as well, so a
	// deploy across midnight or a fresh table does not wait a day.
	const job = new CronJob('0 5 0 * * *', runActivityRollup, null, true, 'Europe/Istanbul');
	setTimeout(runActivityRollup, 60 * 1000);
	logger.debug('Initiated cron job for daily activity rollup.', {running: job.running});
}

function initActivityHeartbeatCleanupCronJob() {
	// Her gun 03:45 LA — 90 gun once heartbeat'leri sil. Tablonun sismesini onler.
	const job = new CronJob(
		'0 45 3 * * *',
		async () => {
			try {
				// Never delete a day the rollup has not kept yet.
				await rollupDailyActivity();
				const ninetyDaysAgo = BigInt(Math.floor((Date.now() - 90 * 24 * 60 * 60 * 1000) / 60000));
				const result = await getPrisma().userActivityHeartbeat.deleteMany({
					where: {minute_bucket: {lt: ninetyDaysAgo}},
				});
				if (result.count > 0) {
					logger.info(`[ActivityCleanup] Deleted ${result.count} old heartbeat(s)`);
				}
				// Daily visitor rows feed the dashboard's year card: kept 400 days.
				const visits = await getPrisma().dailyVisitor.deleteMany({
					where: {first_at: {lt: new Date(Date.now() - 400 * 24 * 60 * 60 * 1000)}},
				});
				if (visits.count > 0) {
					logger.info(`[ActivityCleanup] Deleted ${visits.count} old daily visitor row(s)`);
				}
			} catch (e) {
				logger.error('[ActivityCleanup] cron failed', {error: e});
			}
		},
		null,
		true,
		'America/Los_Angeles'
	);
	logger.debug('Initiated cron job for activity heartbeat cleanup.', {running: job.running});
}

function initWarmupSolveCleanupCronJob() {
	// Daily 03:50 LA: warm-up solves older than the heatmap's window count toward nothing.
	const job = new CronJob(
		'0 50 3 * * *',
		async () => {
			try {
				const cutoff = BigInt(Date.now() - WARMUP_SOLVE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
				const result = await getPrisma().warmupSolve.deleteMany({
					where: {started_at: {lt: cutoff}},
				});
				if (result.count > 0) {
					logger.info(`[WarmupSolveCleanup] Deleted ${result.count} old warm-up solve(s)`);
				}
			} catch (e) {
				logger.error('[WarmupSolveCleanup] cron failed', {error: e});
			}
		},
		null,
		true,
		'America/Los_Angeles'
	);
	logger.debug('Initiated cron job for warm-up solve cleanup.', {running: job.running});
}

function initArchiveFreezeCronJob() {
	// Her gun 04:00 LA — end_date'i 30 gun gecen arsivleri donmus yap
	// Donmus arsivler artik re-sync'lenmez, sadece okunur
	const job = new CronJob(
		'0 0 4 * * *',
		async () => {
			try {
				await freezeOldArchives();
			} catch (e) {
				logger.error('[Archive] freeze cron failed', {error: e});
			}
		},
		null,
		true,
		'America/Los_Angeles',
	);
	logger.debug('Initiated cron job for archive freeze.', {running: job.running});
}

function initCompetitionFollowCleanupCronJob() {
	// Her gun 03:30 — bitmis yarismalarin takip kayitlarini sil
	// 1) state'i olan comps: end_date + 7 gun gecince
	// 2) state'i olmayan comps (sadece takipci): created_at + 60 gun gecince fallback
	const job = new CronJob(
		'0 30 3 * * *',
		async () => {
			try {
				const prisma = getPrisma();
				const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
				const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);

				// 1. State-based: end_date'i 7+ gun gecmis yarismalardaki follow'lari sil
				const expiredStates = await prisma.wcaCompetitionNotificationState.findMany({
					where: {end_date: {lt: sevenDaysAgo}},
					select: {competition_id: true},
					distinct: ['competition_id'],
				});
				let stateBasedCount = 0;
				if (expiredStates.length > 0) {
					const ids = expiredStates.map((s) => s.competition_id);
					const result = await prisma.competitionFollow.deleteMany({
						where: {competition_id: {in: ids}},
					});
					stateBasedCount = result.count;
				}

				// 2. Fallback: 60+ gun once olusturulmus follow kayitlari (state yoksa)
				// Cogu WCA yarismasi 1-3 gun, en uzunu da 7 gun. 60 gun guvenli sinir.
				const orphanResult = await prisma.competitionFollow.deleteMany({
					where: {created_at: {lt: sixtyDaysAgo}},
				});

				const total = stateBasedCount + orphanResult.count;
				if (total > 0) {
					logger.info(
						`[CompFollowCleanup] removed ${stateBasedCount} state-based + ${orphanResult.count} orphan follow record(s)`,
					);
				}
			} catch (e) {
				logger.error('[CompFollowCleanup] cleanup failed', {error: e});
			}
		},
		null,
		true,
		'America/Los_Angeles',
	);
	logger.debug('Initiated cron job for competition follow cleanup.', {running: job.running});
}

function initSiteMapGenerationCronJob() {
	// Every 2nd hour
	const job = new CronJob(
		'0 0 */2 * * *',
		async () => {
			logger.info('Requesting sitemap to be updated');
			initSiteMapGeneration();
		},
		null,
		true,
		'America/Los_Angeles'
	);
	logger.debug('Initiated dev cron job for generating sitemap.', {
		running: job.running,
	});
}

function initUnverifiedAccountCleanupCronJob() {
	const job = new CronJob(
		'0 */5 * * * *',
		async () => {
			try {
				const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000);
				const result = await getPrisma().userAccount.deleteMany({
					where: {
						email_verified: false,
						created_at: {
							lt: thirtyMinAgo,
						},
					},
				});
				if (result.count > 0) {
					logger.info(`Deleted ${result.count} unverified account(s)`);
				}
			} catch (e) {
				logger.error('Error cleaning up unverified accounts', {error: e});
			}
		},
		null,
		true,
		'America/Los_Angeles'
	);

	logger.debug('Initiated cron job for unverified account cleanup.', {
		running: job.running,
	});
}

/**
 * Eski EmailVerification ve ForgotPassword kayitlarini siler.
 * EV expiry: 30 dakika, FP expiry: 15 dakika. Suresi dolmus tum kayitlar
 * temizlenir — DB sismesini onler ve eski kodlarla brute force yuzeyini azaltir.
 */
function initAuthArtifactCleanupCronJob() {
	const job = new CronJob(
		'0 */10 * * * *',
		async () => {
			try {
				const evThreshold = new Date(Date.now() - 30 * 60 * 1000);
				const evResult = await getPrisma().emailVerification.deleteMany({
					where: {created_at: {lt: evThreshold}},
				});

				const fpThreshold = new Date(Date.now() - 15 * 60 * 1000);
				const fpResult = await getPrisma().forgotPassword.deleteMany({
					where: {created_at: {lt: fpThreshold}},
				});

				if (evResult.count > 0 || fpResult.count > 0) {
					logger.info(`Cleaned auth artifacts: ${evResult.count} EV, ${fpResult.count} FP`);
				}
			} catch (e) {
				logger.error('Error cleaning up auth artifacts', {error: e});
			}
		},
		null,
		true,
		'America/Los_Angeles'
	);

	logger.debug('Initiated cron job for auth artifact cleanup.', {
		running: job.running,
	});
}

function initProPremiumExpiryCronJob() {
	const job = new CronJob(
		'0 0 * * * *',
		async () => {
			try {
				const prisma = getPrisma();
				const now = new Date();

				const proResult = await prisma.userAccount.updateMany({
					where: {
						is_pro: true,
						pro_expires_at: {lt: now},
					},
					data: {
						is_pro: false,
						pro_expires_at: null,
					},
				});

				const premiumResult = await prisma.userAccount.updateMany({
					where: {
						is_premium: true,
						premium_expires_at: {lt: now},
					},
					data: {
						is_premium: false,
						premium_expires_at: null,
					},
				});

				const total = proResult.count + premiumResult.count;
				if (total > 0) {
					logger.info(`[ProExpiry] Expired ${proResult.count} Pro and ${premiumResult.count} Premium membership(s)`);
				}
			} catch (e) {
				logger.error('[ProExpiry] Error expiring memberships', {error: e});
			}
		},
		null,
		true,
		'America/Los_Angeles'
	);

	logger.debug('Initiated cron job for Pro/Premium expiry.', {running: job.running});
}

function initDailyGoalReminderCronJob() {
	// Her saat basinda
	const job = new CronJob(
		'0 0 * * * *',
		async () => {
			await checkDailyGoalReminders();
		},
		null,
		true,
		'America/Los_Angeles'
	);

	logger.debug('Initiated cron job for daily goal reminders.', {
		running: job.running,
	});
}

async function checkDailyGoalReminders() {
	try {
		const prisma = getPrisma();
		const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

		// Reminder acik + son 1 saat icinde bildirim gonderilmemis kullanicilar
		const users = await prisma.userAccount.findMany({
			where: {
				daily_goal_reminder: true,
				OR: [
					{last_daily_goal_reminder: null},
					{last_daily_goal_reminder: {lt: oneHourAgo}},
				],
			},
			select: {
				id: true,
				daily_goal_count_room_solves: true,
				daily_goal_count_warmup_solves: true,
				daily_goals: {where: {enabled: true}},
			},
		});

		if (users.length === 0) return;

		const todayStart = new Date();
		todayStart.setHours(0, 0, 0, 0);
		const todayStartMs = BigInt(todayStart.getTime());

		let sentCount = 0;

		for (const user of users) {
			if (user.daily_goals.length === 0) continue;

			// When the user counts room solves toward goals, pre-bucket today's room
			// solves (DNF excluded) by coarse event key so each goal can add its share.
			let roomCountByKey: Record<string, number> | null = null;
			if (user.daily_goal_count_room_solves) {
				roomCountByKey = {};
				const roomSolves = await prisma.friendlyRoomSolve.findMany({
					where: {
						dnf: false,
						created_at: {gte: todayStart},
						participant: {user_id: user.id},
					},
					select: {room: {select: {cube_type: true}}},
				});
				for (const rs of roomSolves) {
					const key = getBucketEventKey(rs.room.cube_type, null);
					roomCountByKey[key] = (roomCountByKey[key] || 0) + 1;
				}
			}

			const incompleteGoals: Array<{cube_type: string; current: number; target: number}> = [];

			for (const goal of user.daily_goals) {
				let count = await prisma.solve.count({
					where: {
						user_id: user.id,
						cube_type: goal.cube_type,
						from_timer: true,
						started_at: {gte: todayStartMs},
					},
				});

				if (roomCountByKey) {
					count += roomCountByKey[getBucketEventKey(goal.cube_type, goal.scramble_subset)] || 0;
				}

				// Warm-up solves, matched like the solve count above (cube type).
				if (user.daily_goal_count_warmup_solves) {
					count += await prisma.warmupSolve.count({
						where: {
							user_id: user.id,
							cube_type: goal.cube_type,
							started_at: {gte: todayStartMs},
						},
					});
				}

				if (count < goal.target) {
					incompleteGoals.push({
						cube_type: goal.cube_type,
						current: count,
						target: goal.target,
					});
				}
			}

			if (incompleteGoals.length === 0) continue;

			// Bildirim gonder
			const first = incompleteGoals[0];
			const cubeName = CUBE_NAMES[first.cube_type] || first.cube_type;
			const body =
				incompleteGoals.length === 1
					? `${cubeName}: ${first.current}/${first.target}`
					: `${cubeName}: ${first.current}/${first.target} (+${incompleteGoals.length - 1})`;

			sendPushToUser(user.id, 'ZKT Timer', body).catch(() => {});
			sentCount++;

			// Son bildirim zamanini guncelle
			await prisma.userAccount.update({
				where: {id: user.id},
				data: {last_daily_goal_reminder: new Date()},
			});
		}

		if (sentCount > 0) {
			logger.info(`[DailyGoal] Sent reminders to ${sentCount} user(s)`);
		}
	} catch (error) {
		logger.error('[DailyGoal] Reminder cron error:', error);
	}
}
