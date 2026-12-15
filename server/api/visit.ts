import {Request, Response} from 'express';
import {getPrisma} from '../database';
import {getMe} from '../util/auth';
import {extractIp} from '../util/request';
import {checkRateLimit} from '../services/rate_limit';
import {logger} from '../services/logger';
import {isVisitorId} from '../../shared/visitor_id';
import {istanbulDayKey} from '../util/dashboard_windows';

// A device sends one ping a day, two when it signs in. The budget is wide because a
// club or a school puts many devices behind one address.
const MAX_PINGS_PER_IP_PER_HOUR = 120;

/**
 * POST /api/visit {visitorId}
 *
 * The client's once-a-day "this device used the app today" (client/util/visitor-ping.ts),
 * signed in or not. Feeds the admin dashboard's total / member / anonymous counts.
 * The account comes from the session (cookie or native Bearer), never from the body.
 */
export async function visitHandler(req: Request, res: Response): Promise<void> {
	const limit = await checkRateLimit(`visit:ip:${extractIp(req)}`, MAX_PINGS_PER_IP_PER_HOUR, 3600);
	if (!limit.allowed) {
		res.status(429).end();
		return;
	}

	const visitorId = req.body?.visitorId;
	if (!isVisitorId(visitorId)) {
		res.status(400).end();
		return;
	}

	try {
		const me = await getMe(req as any).catch((): null => null);
		const userId: string | null = me?.id || null;
		const now = new Date();
		const day = istanbulDayKey(now);
		// The day's first ping creates the row; a later signed-in ping only attaches the
		// account, so a device that signed in today is not also counted as anonymous.
		await getPrisma().$executeRaw`
			INSERT INTO daily_visitor (day, visitor_id, user_id, first_at)
			VALUES (${day}::date, ${visitorId}, ${userId}, ${now})
			ON CONFLICT (day, visitor_id) DO UPDATE SET user_id = EXCLUDED.user_id
			WHERE EXCLUDED.user_id IS NOT NULL AND daily_visitor.user_id IS DISTINCT FROM EXCLUDED.user_id
		`;
	} catch (e) {
		logger.error('[Visit] record failed', {error: (e as any)?.message});
		res.status(500).end();
		return;
	}
	res.status(204).end();
}
