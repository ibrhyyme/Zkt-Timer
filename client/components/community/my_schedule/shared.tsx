import React, {useEffect, useState} from 'react';
import {ArrowSquareOut} from 'phosphor-react';
import block from '../../../styles/bem';
import {openInAppBrowser} from '../../../util/external-link';

export const b = block('my-schedule');

export const I18N_LOCALE_MAP: Record<string, string> = {
	tr: 'tr-TR',
	en: 'en-US',
	es: 'es-ES',
	ru: 'ru-RU',
};

export const ROLE_COLORS: Record<string, string> = {
	competitor: 'primary',
	'staff-judge': 'blue',
	'staff-scrambler': 'purple',
	'staff-runner': 'orange',
	'staff-dataentry': 'gray',
	'staff-announcer': 'gray',
};

export function formatTime(isoString: string, locale: string): string {
	const date = new Date(isoString);
	return date.toLocaleTimeString(locale, {hour: '2-digit', minute: '2-digit'});
}

/** "17:00 - 18:00", or the start alone when no end was set (it then repeats the start). */
export function formatTimeRange(start: string, end: string | null | undefined, locale: string): string {
	const from = formatTime(start, locale);
	return end && end !== start ? `${from} - ${formatTime(end, locale)}` : from;
}

export function formatDayHeader(dateStr: string, locale: string): string {
	const date = new Date(dateStr + 'T00:00:00');
	return date.toLocaleDateString(locale, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
}

/**
 * "2026-12-05" for an instant, in the reader's zone. Times on these pages are shown
 * in that zone, so the day they are listed under has to be read in it too: the
 * UTC day put an American evening round under the next day.
 */
export function localDayKey(isoString: string): string {
	const d = new Date(isoString);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * A calendar date, sent as "YYYY-MM-DD" (WCA) or as midnight UTC (ZKT). Parsed as
 * an instant it reads a day early anywhere west of Greenwich, so it is read and
 * written in UTC.
 */
function calendarDate(value: string): Date {
	return new Date((value || '').slice(0, 10) + 'T00:00:00Z');
}

// Kept formatters: toLocaleDateString builds a new one on every call, which was
// most of the time spent drawing the list of about 480 competitions.
const calendarFormatters = new Map<string, Intl.DateTimeFormat>();

function formatCalendarDate(date: Date, locale: string, opts: Intl.DateTimeFormatOptions): string {
	// format() throws on a missing date; toLocaleDateString did not.
	if (Number.isNaN(date.getTime())) return String(date);
	const key = `${locale}|${opts.month}|${opts.year || ''}`;
	let formatter = calendarFormatters.get(key);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat(locale, {...opts, timeZone: 'UTC'});
		calendarFormatters.set(key, formatter);
	}
	return formatter.format(date);
}

/** "5 Aralık" for a calendar date. */
export function formatDayMonth(value: string, locale: string): string {
	return formatCalendarDate(calendarDate(value), locale, {day: 'numeric', month: 'long'});
}

export function formatDateRange(startDate: string, endDate: string, locale: string): string {
	const start = calendarDate(startDate);
	const end = calendarDate(endDate);
	const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) => formatCalendarDate(d, locale, opts);

	const startKey = startDate?.slice(0, 10);
	const endKey = endDate?.slice(0, 10);
	if (startKey === endKey) {
		return fmt(start, {day: 'numeric', month: 'short', year: 'numeric'});
	}
	return `${fmt(start, {day: 'numeric', month: 'short'})} - ${fmt(end, {day: 'numeric', month: 'short', year: 'numeric'})}`;
}

export function formatWcaTime(centiseconds: number): string {
	if (centiseconds === -1) return 'DNF';
	if (centiseconds === -2) return 'DNS';
	if (!centiseconds || centiseconds <= 0) return '—';
	const minutes = Math.floor(centiseconds / 6000);
	const seconds = Math.floor((centiseconds % 6000) / 100);
	const cs = centiseconds % 100;
	if (minutes > 0) {
		return `${minutes}:${seconds.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
	}
	return `${seconds}.${cs.toString().padStart(2, '0')}`;
}

export function formatAttempts(attempts: {result: number}[], numberOfAttempts: number, eventId?: string): string[] {
	const out: string[] = [];
	for (let i = 0; i < numberOfAttempts; i++) {
		out.push(attempts[i] ? formatResult(attempts[i].result, eventId, false) : '—');
	}
	return out;
}

// MBLD (3x3 Multi-Blind) decoding: result encoding
// (99 - solved + missed) * 10000000 + centiseconds * 100 + missed
// Format: "{solved}/{attempted} HH:MM:SS"
export function formatMbldResult(result: number): string {
	if (result === -1) return 'DNF';
	if (result === -2) return 'DNS';
	if (!result || result <= 0) return '—';

	const missed = result % 100;
	const seconds = Math.floor(result / 100) % 100000;
	const points = 99 - Math.floor(result / 10000000);
	const solved = points + missed;
	const attempted = solved + missed;

	// HH:MM:SS or MM:SS
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = seconds % 60;
	const timeStr = h > 0
		? `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
		: `${m}:${s.toString().padStart(2, '0')}`;

	return `${solved}/${attempted} ${timeStr}`;
}

// FMC (3x3 Fewest Moves): singles = integer move count, averages = scaled by 100 (2 decimal)
export function formatFmcResult(result: number, isAverage: boolean): string {
	if (result === -1) return 'DNF';
	if (result === -2) return 'DNS';
	if (!result || result <= 0) return '—';
	if (isAverage) return (result / 100).toFixed(2);
	return String(result);
}

// Event-aware result formatter — format correctly for any event
export function formatResult(result: number, eventId?: string, isAverage: boolean = false): string {
	if (eventId === '333mbf') return formatMbldResult(result);
	if (eventId === '333fm') return formatFmcResult(result, isAverage);
	return formatWcaTime(result);
}

/**
 * The result a competitor is seeded by. Fewest Moves mixes singles (a move count)
 * and averages (hundredths); no single reaches 100 moves, so the size tells them apart.
 */
export function formatSeed(result: number, eventId?: string): string {
	return formatResult(result, eventId, eventId === '333fm' && result >= 100);
}

/** Best first; a missing result goes last. */
export function compareResults(a: number | null | undefined, z: number | null | undefined): number {
	if (!a || !z) return a ? -1 : z ? 1 : 0;
	return a - z;
}

/** What it takes to reach the next round, null when the round names no condition. */
export function advancementLabel(
	t: any,
	type: string | null | undefined,
	level: number | null | undefined,
	eventId: string,
	byAverage: boolean
): string | null {
	if (!type || !level) return null;
	if (type === 'percent') return t('my_schedule.advancement_top_percent', {level});
	if (type === 'attemptResult') return `${t('my_schedule.advancement')}: < ${formatResult(level, eventId, byAverage)}`;
	return t('my_schedule.advancement_top_ranking', {level});
}

/** Case, accents and Turkish letters folded, so "isil" finds "Işıl". */
export function foldText(text: string): string {
	return text
		.trim()
		.toLocaleLowerCase('tr')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/ı/g, 'i');
}

/**
 * Is this competitor the viewer? Both keys are tried: the viewer can hold a WCA id
 * their row in this competition does not carry.
 */
export function isViewer(competitor: any, myWcaId?: string | null, myRegistrantId?: number | null): boolean {
	return (
		(!!myWcaId && competitor.wcaId === myWcaId) ||
		(myRegistrantId != null && competitor.registrantId === myRegistrantId)
	);
}

/**
 * Live result row -> the competitor it belongs to. A ZKT row carries the
 * registration number (its `personLiveId` is the federation's opaque key and says
 * nothing here), a WCA one the WCA id. A row with neither, a newcomer's or one
 * from an older device copy, is looked up by name, and only when nobody else
 * could be meant: two people with one name used to share a highlight and open
 * each other's results.
 */
export function liveRowResolver(competitors: any[] | null | undefined): (row: any) => any | null {
	const byRegistrant = new Map<number, any>();
	const byWcaId = new Map<string, any>();
	const byName = new Map<string, any[]>();
	for (const c of competitors || []) {
		byRegistrant.set(c.registrantId, c);
		if (c.wcaId) byWcaId.set(c.wcaId, c);
		if (c.name) byName.set(c.name, [...(byName.get(c.name) || []), c]);
	}
	return (row) => {
		if (row.personRegistrantId != null) return byRegistrant.get(row.personRegistrantId) || null;
		if (row.personWcaId && byWcaId.has(row.personWcaId)) return byWcaId.get(row.personWcaId);
		const named = byName.get(row.personName) || [];
		const withoutId = named.filter((c) => !c.wcaId);
		const candidates = row.personWcaId || withoutId.length > 0 ? withoutId : named;
		return candidates.length === 1 ? candidates[0] : null;
	};
}

// ISO2 country code → flag emoji (e.g. 'TR' → '🇹🇷')
export function countryFlag(iso2: string | null | undefined): string {
	if (!iso2 || iso2.length !== 2) return '';
	try {
		return iso2
			.toUpperCase()
			.split('')
			.map((c) => String.fromCodePoint(0x1f1a5 + c.charCodeAt(0)))
			.join('');
	} catch {
		return '';
	}
}

// "5 seconds ago", "2 minutes ago", "1 hour ago", "3 days ago"
export function formatTimeAgo(timestamp: number, t: any): string {
	const seconds = Math.floor((Date.now() - timestamp) / 1000);
	if (seconds < 5) return t('my_schedule.updated_just_now');
	if (seconds < 60) return t('my_schedule.updated_x_ago', {value: t('my_schedule.seconds_ago', {count: seconds})});
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return t('my_schedule.updated_x_ago', {value: t('my_schedule.minutes_ago', {count: minutes})});
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return t('my_schedule.updated_x_ago', {value: t('my_schedule.hours_ago', {count: hours})});
	const days = Math.floor(hours / 24);
	return t('my_schedule.updated_x_ago', {value: t('my_schedule.days_ago', {count: days})});
}

/** "Updated 2 minutes ago". Keeps its own clock, so the table around it stays still. */
export function UpdatedAgo({timestamp, t}: {timestamp: number; t: any}) {
	const [, tick] = useState('');
	useEffect(() => {
		// The text itself is the state: a tick that changes nothing draws nothing.
		const id = setInterval(() => tick(formatTimeAgo(timestamp, t)), 30000);
		return () => clearInterval(id);
	}, [timestamp, t]);
	return <>{formatTimeAgo(timestamp, t)}</>;
}

// Top 3 medal emoji
export function rankingMedal(ranking: number | null | undefined): string {
	if (ranking === 1) return '🥇';
	if (ranking === 2) return '🥈';
	if (ranking === 3) return '🥉';
	return '';
}

const RECORD_TAG_BG: Record<string, string> = {
	WR: 'rgba(231, 76, 60, 0.9)',
	CR: 'rgba(243, 156, 18, 0.9)',
	NR: 'rgba(39, 174, 96, 0.9)',
	PR: 'rgba(0, 0, 0, 0.6)',
};

export function RecordTag({tag}: {tag: string | null | undefined}) {
	if (!tag) return null;
	return (
		<sup className="zt-record-tag" style={{
			display: 'inline-block',
			background: RECORD_TAG_BG[tag] || 'rgba(0,0,0,0.6)',
			color: '#fff',
			fontWeight: 700,
			fontSize: '0.55rem',
			lineHeight: 1,
			padding: '0.15rem 0.25rem',
			borderRadius: '0.2rem',
			marginLeft: '0.25rem',
			verticalAlign: 'super',
			textTransform: 'uppercase',
			letterSpacing: '0.02em',
		}}>{tag}</sup>
	);
}

const WCA_EVENTS_MAP: Record<string, string> = {
	'333': '3x3',
	'222': '2x2',
	'444': '4x4',
	'555': '5x5',
	'666': '6x6',
	'777': '7x7',
	'333bf': '3x3 BLD',
	'333fm': '3x3 FMC',
	'333oh': '3x3 OH',
	clock: 'Clock',
	minx: 'Megaminx',
	pyram: 'Pyraminx',
	skewb: 'Skewb',
	sq1: 'Square-1',
	'444bf': '4x4 BLD',
	'555bf': '5x5 BLD',
	'333mbf': '3x3 MBLD',
};

// Official event order. Object key order cannot carry it: integer-like keys
// such as '333' are always enumerated first, in ascending order.
export const WCA_EVENT_ORDER = Object.freeze([
	'333', '222', '444', '555', '666', '777', '333bf', '333fm', '333oh',
	'clock', 'minx', 'pyram', 'skewb', 'sq1', '444bf', '555bf', '333mbf',
]);

export function getEventShortName(eventId: string): string {
	return WCA_EVENTS_MAP[eventId] || eventId;
}

/**
 * Event name in the viewer's language. The names that ride on the data are the
 * federation's (English, "3x3x3 One-Handed") or the server's (Turkish), whatever
 * language the page is in, so the same event read differently tab to tab.
 */
export function localEventName(t: any, eventId: string, fallback?: string | null): string {
	const key = `wca_events.${eventId}`;
	const translated = t(key);
	return translated !== key ? translated : fallback || getEventShortName(eventId);
}

/**
 * A ZKT round in the viewer's language: "Final" for a chain's last round, else
 * "1. Tur". A WCA round keeps the name WCA Live gave it.
 */
export function liveRoundLabel(t: any, round: {number?: number; isFinal?: boolean | null; name?: string}, isZkt: boolean): string {
	if (round.isFinal) return t('zkt_comp.round_final');
	if (isZkt && round.number) return t('zkt_comp.round_n', {n: round.number});
	return round.name || '';
}

/**
 * A block of the programme. A ZKT round ships its parts, so it is named in the viewer's
 * language ("Pyraminx 1. Tur", "3x3 1. Tur, Şans 2"); a WCA activity keeps the name WCA
 * gave it, and so does an item that is no round.
 */
export function scheduleRoundTitle(
	t: any,
	eventId: string | undefined,
	activity: {name?: string; roundNumber?: number | null; isFinal?: boolean | null; chance?: number | null}
): string {
	if (!eventId || !activity.roundNumber) return activity.name || '';
	const round = liveRoundLabel(t, {number: activity.roundNumber, isFinal: activity.isFinal}, true);
	const title = `${localEventName(t, eventId)} ${round}`;
	return activity.chance ? `${title}, ${t('zkt_comp.chance_n', {n: activity.chance})}` : title;
}

/**
 * Is this round of a ZKT event the final for a competitor? `events` are the competition's;
 * on a two-day event only the rounds of the competitor's own day and the shared ones count.
 */
export function isFinalOfCompetitor(
	events: any[] | null | undefined,
	eventId: string,
	roundNumber: number,
	dayLabel?: string | null
): boolean {
	const numbers = (events?.find((e: any) => e.eventId === eventId)?.rounds || [])
		.filter((r: any) => !r.dayLabel || r.dayLabel === dayLabel)
		.map((r: any) => r.dayRoundNumber ?? r.roundNumber);
	return numbers.length > 0 && Math.max(...numbers) === roundNumber;
}

/**
 * Path of a live round. A day-split competition runs a chain per day, with two
 * rounds numbered 1 in one event; the day in the query tells them apart.
 */
export function liveRoundPath(competitionId: string, eventId: string, roundNumber: number, day?: number | null): string {
	const path = `/competitions/${competitionId}/wca-live/${eventId}/${roundNumber}`;
	return day ? `${path}?day=${day}` : path;
}

/** "Şans 2" next to a group of a ZKT Dual Chance round; nothing on other rounds. */
export function ChanceTag({chance, t}: {chance?: number | null; t: any}) {
	if (!chance) return null;
	return <span className={b('chance-tag')}>{t('zkt_comp.chance_n', {n: chance})}</span>;
}

export function EventIcon({eventId, size = 16}: {eventId: string; size?: number}) {
	return <span className={`cubing-icon event-${eventId}`} style={{fontSize: `${size}px`}} title={getEventShortName(eventId)} />;
}

// Clickable WCA ID — opens the person's WCA profile in the external browser.
// Rendered as an <a> so it looks and behaves like a link (hover, middle-click,
// copy link address on web) while still routing through openInAppBrowser on native.
export function WcaIdLink({wcaId, size = 'sm'}: {wcaId: string; size?: 'sm' | 'md'}) {
	const url = `https://www.worldcubeassociation.org/persons/${wcaId}`;
	return (
		<a
			className={b('wca-id-link', {[size]: true})}
			href={url}
			target="_blank"
			rel="noopener noreferrer"
			onClick={(e) => {
				e.preventDefault();
				e.stopPropagation();
				openInAppBrowser(url);
			}}
		>
			<span>{wcaId}</span>
			<ArrowSquareOut size={size === 'md' ? 14 : 12} weight="bold" />
		</a>
	);
}

export function getRoleLabel(assignmentCode: string, t: any): string {
	const roleMap: Record<string, string> = {
		competitor: t('my_schedule.role_competitor'),
		'staff-judge': t('my_schedule.role_judge'),
		'staff-scrambler': t('my_schedule.role_scrambler'),
		'staff-runner': t('my_schedule.role_runner'),
		'staff-dataentry': t('my_schedule.role_staff'),
		'staff-announcer': t('my_schedule.role_staff'),
	};
	return roleMap[assignmentCode] || assignmentCode;
}

/** `roundNumber`: the number to write when it is not the code's own (two-day ZKT events). */
export function parseActivityCodeLabel(activityCode: string, roundNumber?: number | null): string {
	const match = activityCode.match(/^(\w+)-r(\d+)(?:-g(\d+))?(?:-a(\d+))?$/);
	if (!match) return activityCode;
	const eventName = getEventShortName(match[1]);
	const round = roundNumber ?? match[2];
	const group = match[3];
	let label = `${eventName} R${round}`;
	if (group) label += ` G${group}`;
	return label;
}

export function parseActivityCodeParts(activityCode: string): {eventId: string; roundNumber: number; groupNumber: number | null} | null {
	const match = activityCode.match(/^(\w+)-r(\d+)(?:-g(\d+))?(?:-a(\d+))?$/);
	if (!match) return null;
	return {
		eventId: match[1],
		roundNumber: parseInt(match[2], 10),
		groupNumber: match[3] ? parseInt(match[3], 10) : null,
	};
}

const FORMAT_MAP: Record<string, string> = {
	a: 'Ao5',
	m: 'Mo3',
	'1': 'Bo1',
	'2': 'Bo2',
	'3': 'Bo3',
	// The site's own names. A round with the federation's extension arrives with these:
	// Ao12, which has no WCIF letter, and every round of a two-day event.
	AO5: 'Ao5',
	AO12: 'Ao12',
	MO3: 'Mo3',
	BO1: 'Bo1',
	BO2: 'Bo2',
	BO3: 'Bo3',
};

export function formatRoundFormat(format: string): string {
	return FORMAT_MAP[format] || format;
}

/** Mean of 3, by its WCIF letter or by the site's name. */
export function isMeanOf3(format: string): boolean {
	return formatRoundFormat(format) === 'Mo3';
}

/** The same label for a live round, which knows its attempts and what ranks it. */
export function liveFormatLabel(numAttempts: number, sortBy: string): string {
	if (sortBy !== 'average') return `Bo${numAttempts}`;
	return numAttempts === 3 ? 'Mo3' : `Ao${numAttempts}`;
}
