import {Request, Response} from 'express';
import {getPrisma} from '../database';
import {getMe} from '../util/auth';
import {extractIp} from '../util/request';
import {checkRateLimit} from '../services/rate_limit';
import {logger} from '../services/logger';
import {isVisitorId} from '../../shared/visitor_id';
import {parseVisitorUsage} from '../../shared/visitor_usage';
import {istanbulDayKey} from '../util/dashboard_windows';

// A device sends one ping a day, two when it signs in, and without an account one more each
// time the page is left with new usage. The budget is wide because a club or a school puts
// many devices behind one address.
const MAX_PINGS_PER_IP_PER_HOUR = 600;

/**
 * POST /api/visit {visitorId, usage?}
 *
 * The client's once-a-day "this device used the app today" (client/util/visitor-ping.ts),
 * signed in or not. Feeds the admin dashboard's total / member / anonymous counts.
 * The account comes from the session (cookie or native Bearer), never from the body.
 * `usage` is the day's running total without an account (shared/visitor_usage.ts).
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
		const usage = parseVisitorUsage(req.body?.usage);
		// The day's first ping creates the row; a later signed-in ping only attaches the
		// account, so a device that signed in today is not also counted as anonymous. Usage is
		// a running total, so the larger count and the union win and a repeat changes nothing.
		await getPrisma().$executeRaw`
			INSERT INTO daily_visitor (day, visitor_id, user_id, first_at, solves, pages, opened_signup)
			VALUES (${day}::date, ${visitorId}, ${userId}, ${now}, ${usage.solves}, ${usage.pages}::text[], ${usage.signup})
			ON CONFLICT (day, visitor_id) DO UPDATE SET
				user_id = COALESCE(EXCLUDED.user_id, daily_visitor.user_id),
				solves = GREATEST(daily_visitor.solves, EXCLUDED.solves),
				pages = ARRAY(SELECT DISTINCT p FROM unnest(daily_visitor.pages || EXCLUDED.pages) AS p ORDER BY p),
				opened_signup = daily_visitor.opened_signup OR EXCLUDED.opened_signup
			WHERE (EXCLUDED.user_id IS NOT NULL AND daily_visitor.user_id IS DISTINCT FROM EXCLUDED.user_id)
				OR EXCLUDED.solves > daily_visitor.solves
				OR NOT (daily_visitor.pages @> EXCLUDED.pages)
				OR (EXCLUDED.opened_signup AND NOT daily_visitor.opened_signup)
		`;
	} catch (e) {
		logger.error('[Visit] record failed', {error: (e as any)?.message});
		res.status(500).end();
		return;
	}
	res.status(204).end();
}
