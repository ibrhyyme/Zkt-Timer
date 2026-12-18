import {todayBoundsIstanbul} from '../util/calendar_window';
import type {TimeWindow} from '../util/dashboard_windows';

// What the admins' signup digest counts and says (cron_signup_digest.ts sends it).
// Three times a day, each with the running total of the Istanbul calendar day.

export type SignupDigestSlot = 'morning' | 'afternoon' | 'evening';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SignupDigestWindows {
	today: TimeWindow;
	/** Morning: the whole of yesterday, so signups after the evening digest are told too.
	 *  Evening: yesterday up to this hour. Afternoon: none. */
	yesterday: TimeWindow | null;
}

export function signupDigestWindows(slot: SignupDigestSlot, now: Date): SignupDigestWindows {
	const {start} = todayBoundsIstanbul(now);
	const yesterdayStart = new Date(start.getTime() - DAY_MS);
	const today = {start, end: now};
	if (slot === 'morning') return {today, yesterday: {start: yesterdayStart, end: start}};
	if (slot === 'evening') return {today, yesterday: {start: yesterdayStart, end: new Date(now.getTime() - DAY_MS)}};
	return {today, yesterday: null};
}

export function signupDigestBody(slot: SignupDigestSlot, today: number, yesterday: number): string {
	if (slot === 'morning') return `Dün toplam ${yesterday} kişi üye oldu. Bugün şu ana kadar ${today}.`;
	const total = `Bugün toplam ${today} kişi üye oldu.`;
	return slot === 'evening' ? `${total} Dün bu saatte ${yesterday} kişiydi.` : total;
}
