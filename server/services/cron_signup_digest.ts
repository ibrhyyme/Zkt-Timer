import {CronJob} from 'cron';
import {logger} from './logger';
import {getPrisma} from '../database';
import {acquireRedisLock, createRedisKey, RedisNamespace} from './redis';
import {sendPushToUser} from './push';
import {signupDigestBody, signupDigestWindows, type SignupDigestSlot} from './signup_digest';
import AdminSignupDigestNotification from '../resources/notification_types/admin_signup_digest';
import type {TimeWindow} from '../util/dashboard_windows';

// Tells the admins how many members joined, at 10:00, 15:00 and 20:00 Istanbul time,
// instead of one notification per signup. The lock is never released: it outlives the
// tick, so in a multi-instance deploy only one instance sends.

const SLOT_HOURS: Record<SignupDigestSlot, number> = {morning: 10, afternoon: 15, evening: 20};
const TICK_LOCK_TTL_MS = 60 * 60 * 1000;
const LOCK_KEY = createRedisKey(RedisNamespace.SIGNUP_DIGEST, 'lock');

export function initSignupDigestCronJob() {
	for (const slot of Object.keys(SLOT_HOURS) as SignupDigestSlot[]) {
		const job = new CronJob(
			`0 0 ${SLOT_HOURS[slot]} * * *`,
			async () => {
				try {
					const lock = await acquireRedisLock(LOCK_KEY, TICK_LOCK_TTL_MS);
					if (!lock) return;
					await runSignupDigest(slot);
				} catch (err: any) {
					logger.error('[SignupDigest] tick crashed', {slot, err: err?.message});
				}
			},
			null,
			true,
			'Europe/Istanbul'
		);
		logger.debug('[SignupDigest] cron initialized', {slot, running: job.running});
	}
}

// Verified accounts only: an unverified one is deleted after 30 minutes (cron.ts).
function countMembers(w: TimeWindow): Promise<number> {
	return getPrisma().userAccount.count({
		where: {email_verified: true, created_at: {gte: w.start, lt: w.end}},
	});
}

export async function runSignupDigest(slot: SignupDigestSlot, now: Date = new Date()): Promise<void> {
	const windows = signupDigestWindows(slot, now);
	const [today, yesterday, admins] = await Promise.all([
		countMembers(windows.today),
		windows.yesterday ? countMembers(windows.yesterday) : 0,
		getPrisma().userAccount.findMany({where: {admin: true}}),
	]);
	const body = signupDigestBody(slot, today, yesterday);

	for (const admin of admins) {
		try {
			const notification = new AdminSignupDigestNotification(
				{user: admin as any, triggeringUser: admin as any, sendEmail: false},
				body
			);
			await notification.send();
			await sendPushToUser(admin.id, notification.subject(), body, {link: '/admin/users'});
		} catch (err: any) {
			logger.warn('[SignupDigest] notify failed', {adminId: admin.id, err: err?.message});
		}
	}
	logger.info('[SignupDigest] sent', {slot, today, yesterday, admins: admins.length});
}
