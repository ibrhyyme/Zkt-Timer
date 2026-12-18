// Labels for the report modals: periods as words in the admin's language, durations.
import {ReportPeriod, periodRange} from '../../../../shared/util/report_period';

/** A day key (YYYY-MM-DD) as a UTC date, for Intl formatting with timeZone UTC. */
export function keyToDate(key: string): Date {
	const [y, m, d] = key.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d || 1));
}

/** Today in Istanbul as YYYY-MM-DD: the calendar every admin report counts in. */
export function istanbulTodayKey(): string {
	return new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit'}).format(
		new Date()
	);
}

function format(locale: string, options: Intl.DateTimeFormatOptions, d: Date): string {
	try {
		return new Intl.DateTimeFormat(locale, {...options, timeZone: 'UTC'}).format(d);
	} catch {
		return d.toISOString().slice(0, 10);
	}
}

/** "Friday 18 December 2026", "14 - 20 December 2026", "December 2026", "2026". */
export function periodLabel(period: ReportPeriod, date: string, locale: string): string {
	const {from, to} = periodRange(period, date);
	if (period === 'day') return format(locale, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}, keyToDate(from));
	if (period === 'month') return format(locale, {month: 'long', year: 'numeric'}, keyToDate(from));
	if (period === 'year') return from.slice(0, 4);
	try {
		const fmt = new Intl.DateTimeFormat(locale, {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'});
		return (fmt as any).formatRange(keyToDate(from), keyToDate(to));
	} catch {
		return `${from} - ${to}`;
	}
}

/** A row label: "Fri 18 Dec" for a day, "December" for a month. */
export function rowLabel(key: string, locale: string): string {
	if (key.length === 7) return format(locale, {month: 'long'}, keyToDate(key));
	return format(locale, {weekday: 'short', day: 'numeric', month: 'short'}, keyToDate(key));
}

export function formatMinutes(minutes: number, t: (k: string) => string): string {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	if (h === 0) return `${m} ${t('admin_dashboard.duration_min')}`;
	if (m === 0) return `${h} ${t('admin_dashboard.duration_hour')}`;
	return `${h} ${t('admin_dashboard.duration_hour')} ${m} ${t('admin_dashboard.duration_min')}`;
}
