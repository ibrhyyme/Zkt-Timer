import type { TFunction } from 'i18next';
import { getCubeTypeInfoById } from '../../util/cubes/util';
import { localEventName } from '../../components/community/my_schedule/shared';
import { getTimeString } from '../../util/time';

/** Names and numbers of the year in review, in the reader's language. */

/** The timer's own name for a puzzle ("3x3"), else the WCA event's ("3x3x3 One-Handed"). */
export function yearEventName(t: TFunction, event: string): string {
	return getCubeTypeInfoById(event)?.name || localEventName(t, event, event);
}

/** 1-12 to "March" (style long) or "M" (narrow). */
export function monthName(lang: string, month: number, style: 'long' | 'narrow' = 'long'): string {
	return new Intl.DateTimeFormat(lang, { month: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, month - 1, 15)));
}

/** 0 Monday ... 6 Sunday to its name. */
export function weekdayName(lang: string, weekday: number): string {
	// 2024-01-01 was a Monday.
	return new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + weekday)));
}

/** An hour of the day as the reader's clock writes it ("21:00", "9 PM"). */
export function hourLabel(lang: string, hour: number): string {
	return new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1, hour)));
}

/** "2026-11-14" to "14 November". */
export function dayLabel(lang: string, day: string): string {
	const [y, m, d] = day.split('-').map(Number);
	return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatCount(lang: string, n: number): string {
	return new Intl.NumberFormat(lang).format(n);
}

/** A solve time, always with two decimals. */
export function formatSolveTime(seconds: number | null | undefined): string {
	return seconds == null ? '-' : getTimeString(seconds, 2);
}

/** "2026-11-14" to "14 Nov". */
export function shortDayLabel(lang: string, day: string): string {
	const [y, m, d] = day.split('-').map(Number);
	return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Medal colours, the same on the story and the picture. */
export const MEDAL_COLORS = { gold: '#f5c518', silver: '#c9d1d9', bronze: '#cd7f32' } as const;
