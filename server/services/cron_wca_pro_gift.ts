import {CronJob} from 'cron';
import {logger} from './logger';
import {acquireRedisLock, createRedisKey, RedisNamespace} from './redis';
import {runWcaProGiftTick} from './wca_pro_gift';

// Hands out WCA competition Pro gifts (wca_pro_gift.ts). Every five minutes; each
// competition's registration list is read far less often than that. Redis lock, so in a
// multi-instance deploy only one instance runs a tick.

const TICK_LOCK_TTL_MS = 4 * 60 * 1000;
const LOCK_KEY = createRedisKey(RedisNamespace.WCA_PRO_GIFT, 'lock');

export function initWcaProGiftCronJob() {
	const job = new CronJob(
		'15 */5 * * * *',
		async () => {
			try {
				const lock = await acquireRedisLock(LOCK_KEY, TICK_LOCK_TTL_MS);
				if (!lock) return;
				await runWcaProGiftTick();
			} catch (err: any) {
				logger.error('[WcaProGift] tick crashed', {err: err?.message});
			}
		},
		null,
		true,
		'America/Los_Angeles'
	);
	logger.debug('[WcaProGift] cron initialized', {running: job.running});
}
