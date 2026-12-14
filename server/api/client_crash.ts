import {Request, Response} from 'express';
import {getMe} from '../util/auth';
import {extractIp} from '../util/request';
import {checkRateLimit} from '../services/rate_limit';
import {logger} from '../services/logger';
import {recordClientCrash} from '../models/client_crash';
import {sanitizeCrashReport} from '../util/client_crash/stack';

// A page that keeps failing sends a handful per load (the client caps itself at 10),
// so this only stops a broken loop or someone filling the table.
const MAX_REPORTS_PER_IP_PER_HOUR = 60;

/**
 * POST /api/client-crash
 *
 * Error reports from the web app and the native WebView (client/util/crash/). The body
 * limit (32 KB) is mounted in server/app.ts ahead of the global JSON parser. Signed-in
 * reports carry the account (cookie or native Bearer) so a crash can be matched to a
 * support request; nothing leaves our server.
 */
export async function clientCrashHandler(req: Request, res: Response): Promise<void> {
	const limit = await checkRateLimit(`client_crash:ip:${extractIp(req)}`, MAX_REPORTS_PER_IP_PER_HOUR, 3600);
	if (!limit.allowed) {
		res.status(429).end();
		return;
	}

	const report = sanitizeCrashReport(req.body);
	if (!report) {
		res.status(400).end();
		return;
	}

	try {
		const me = await getMe(req as any).catch((): null => null);
		await recordClientCrash(report, me?.id || null, String(req.headers['user-agent'] || ''));
	} catch (e) {
		logger.error('[ClientCrash] record failed', {error: (e as any)?.message});
	}
	res.status(204).end();
}
