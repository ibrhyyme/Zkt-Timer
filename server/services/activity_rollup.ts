import {Prisma} from '@prisma/client';
import {getPrisma} from '../database';
import {dateToMinuteBucket, istanbulDayStart, todayBoundsIstanbul} from '../util/calendar_window';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The last Istanbul day already rolled up, or null when nothing is. */
export async function lastRolledDay(): Promise<string | null> {
	const rows = await getPrisma().$queryRaw<Array<{day: string | null}>>`
		SELECT to_char(MAX(day), 'YYYY-MM-DD') AS day FROM user_daily_activity
	`;
	return rows[0]?.day ?? null;
}

/**
 * Rolls every finished Istanbul day of heartbeats into user_daily_activity (minutes per
 * member per day). Heartbeats are deleted after 90 days; the rollup keeps the days for
 * good. It recounts from the day before the last rolled one, so a run that raced the
 * last heartbeats of a day corrects itself, and from the oldest heartbeat when nothing
 * is rolled yet. Idempotent: a day is recounted, never added twice. Today is left to
 * the readers, which take the days after the last rolled one from heartbeats.
 */
export async function rollupDailyActivity(now: Date = new Date()): Promise<number> {
	const last = await lastRolledDay();
	const until = dateToMinuteBucket(todayBoundsIstanbul(now).start);
	const since = last
		? Prisma.sql`AND minute_bucket >= ${dateToMinuteBucket(new Date(istanbulDayStart(last).getTime() - DAY_MS))}`
		: Prisma.empty;
	return getPrisma().$executeRaw`
		INSERT INTO user_daily_activity (day, user_id, minutes)
		SELECT (to_timestamp(minute_bucket * 60) AT TIME ZONE 'Europe/Istanbul')::date, user_id, COUNT(*)::int
		FROM user_activity_heartbeat
		WHERE minute_bucket < ${until} ${since}
		GROUP BY 1, 2
		ON CONFLICT (day, user_id) DO UPDATE SET minutes = EXCLUDED.minutes
		WHERE user_daily_activity.minutes IS DISTINCT FROM EXCLUDED.minutes
	`;
}
