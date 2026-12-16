import {getPrisma} from '../database';
import {resolveStack} from '../util/client_crash/source_map';
import {CrashReport, crashFingerprint, describeUserAgent, topFrameKey} from '../util/client_crash/stack';

/** YYYY-MM-DD on the Istanbul calendar, the day the admin panel reads. */
export function istanbulDay(date = new Date()): string {
	return new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Istanbul'}).format(date);
}

/** Adds to today's session counters. Signed-in sessions only (see ClientSessionDaily). */
export async function countClientSession(sessions: number, crashed: number): Promise<void> {
	if (!sessions && !crashed) return;
	const day = istanbulDay();
	await getPrisma().$executeRaw`
		INSERT INTO client_session_daily (day, sessions, crashed_sessions)
		VALUES (${day}, ${sessions}, ${crashed})
		ON CONFLICT (day) DO UPDATE SET
			sessions = client_session_daily.sessions + EXCLUDED.sessions,
			crashed_sessions = client_session_daily.crashed_sessions + EXCLUDED.crashed_sessions
	`;
}

/**
 * Stores one report into its group. One atomic upsert: count, fatal flag and the
 * per-browser / OS / platform counters move together.
 *
 * The sample stack follows the newest report, except that a resolved sample is not
 * replaced by an unresolved one (a client still on an older build). The steps go with the
 * stack, empty or not: steps of one report under the stack of another would mislead.
 */
export async function recordClientCrash(report: CrashReport, userId: string | null, userAgent: string): Promise<void> {
	const stack = resolveStack(report.stack, report.release);
	const component = report.componentStack ? resolveStack(report.componentStack, report.release) : null;
	const topKey = topFrameKey(stack.resolved, stack.frames);
	const fingerprint = crashFingerprint(report.message, topKey);
	const {browser, os} = describeUserAgent(userAgent);
	const fatal = report.kind === 'boundary';
	const componentStack = component?.text || report.componentStack;
	const steps = report.steps && JSON.stringify(report.steps);

	const rows = await getPrisma().$queryRaw<Array<{id: string}>>`
		INSERT INTO client_crash_group (
			id, fingerprint, message, fatal, top_frame, sample_stack, resolved_stack, component_stack,
			sample_steps, sample_path, sample_release, count, browsers, os, platforms, first_seen_at, last_seen_at
		) VALUES (
			gen_random_uuid(), ${fingerprint}, ${report.message}, ${fatal}, ${topKey}, ${report.stack},
			${stack.text}, ${componentStack}, ${steps}::text::jsonb, ${report.path}, ${report.release}, 1,
			jsonb_build_object(${browser}::text, 1), jsonb_build_object(${os}::text, 1),
			jsonb_build_object(${report.platform}::text, 1), timezone('utc', now()), timezone('utc', now())
		)
		ON CONFLICT (fingerprint) DO UPDATE SET
			count = client_crash_group.count + 1,
			fatal = client_crash_group.fatal OR EXCLUDED.fatal,
			sample_stack = CASE WHEN EXCLUDED.resolved_stack IS NOT NULL OR client_crash_group.resolved_stack IS NULL
				THEN EXCLUDED.sample_stack ELSE client_crash_group.sample_stack END,
			sample_steps = CASE WHEN EXCLUDED.resolved_stack IS NOT NULL OR client_crash_group.resolved_stack IS NULL
				THEN EXCLUDED.sample_steps ELSE client_crash_group.sample_steps END,
			resolved_stack = COALESCE(EXCLUDED.resolved_stack, client_crash_group.resolved_stack),
			top_frame = CASE WHEN EXCLUDED.resolved_stack IS NOT NULL OR client_crash_group.resolved_stack IS NULL
				THEN EXCLUDED.top_frame ELSE client_crash_group.top_frame END,
			sample_release = CASE WHEN EXCLUDED.resolved_stack IS NOT NULL OR client_crash_group.resolved_stack IS NULL
				THEN EXCLUDED.sample_release ELSE client_crash_group.sample_release END,
			component_stack = COALESCE(EXCLUDED.component_stack, client_crash_group.component_stack),
			sample_path = EXCLUDED.sample_path,
			browsers = jsonb_set(client_crash_group.browsers, ARRAY[${browser}::text],
				to_jsonb(COALESCE((client_crash_group.browsers ->> ${browser}::text)::int, 0) + 1)),
			os = jsonb_set(client_crash_group.os, ARRAY[${os}::text],
				to_jsonb(COALESCE((client_crash_group.os ->> ${os}::text)::int, 0) + 1)),
			platforms = jsonb_set(client_crash_group.platforms, ARRAY[${report.platform}::text],
				to_jsonb(COALESCE((client_crash_group.platforms ->> ${report.platform}::text)::int, 0) + 1)),
			last_seen_at = timezone('utc', now())
		RETURNING id
	`;
	const group = rows[0];
	if (!group) return;

	if (userId) {
		await getPrisma().$executeRaw`
			INSERT INTO client_crash_user (group_id, user_id, count, first_seen_at, last_seen_at)
			VALUES (${group.id}, ${userId}, 1, timezone('utc', now()), timezone('utc', now()))
			ON CONFLICT (group_id, user_id) DO UPDATE SET
				count = client_crash_user.count + 1,
				last_seen_at = timezone('utc', now())
		`;
		await countClientSession(report.countSession ? 1 : 0, report.countCrash ? 1 : 0);
	}
}
