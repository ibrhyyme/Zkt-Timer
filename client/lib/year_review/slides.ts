import type { YearReviewQuery } from '../../@types/generated/graphql';

/**
 * The year in review as a story: which cards a user gets, in order. A card appears only with
 * something to say, so a timer-only user never sees an empty competitions card and a
 * competitor who never opened the timer still gets theirs.
 */

export type YearReviewData = YearReviewQuery['yearReview'];

export type YearSlide =
	| 'intro'
	| 'total'
	| 'calendar'
	| 'events'
	| 'months'
	| 'clock'
	| 'best'
	| 'averages'
	| 'progress'
	| 'smart'
	| 'trainer'
	| 'battle'
	| 'competitions'
	| 'comp_list'
	| 'comp_events'
	| 'community'
	| 'persona'
	| 'share'
	| 'empty';

/** The year whose review the app offers now. */
export const YEAR_REVIEW_YEAR = 2026;
/** Entry points (profile card, timer tip) show until this instant; the page itself stays. */
export const YEAR_REVIEW_UNTIL = Date.UTC(2027, 1, 1);

export function isYearReviewSeason(now = Date.now()): boolean {
	return now < YEAR_REVIEW_UNTIL;
}

export function buildYearSlides(review: YearReviewData): YearSlide[] {
	const timer = review.timer;
	const solved = !!timer && timer.total_solves > 0;
	const competed = !!review.wca || !!review.zkt;
	if (!solved && !competed && !review.battle && !(timer && timer.trainer_solves > 0)) return ['empty'];

	const slides: YearSlide[] = ['intro'];
	if (solved) {
		const top = timer.events[0];
		slides.push('total', 'calendar');
		if (timer.events.length > 1) slides.push('events');
		slides.push('months', 'clock');
		if (top?.best_single != null && timer.best_solve) slides.push('best');
		if (top?.best_ao5 != null) slides.push('averages');
		if (top && progressLines(top)) slides.push('progress');
		if (timer.smart_solves > 0) slides.push('smart');
	}
	if (timer && timer.trainer_solves > 0) slides.push('trainer');
	if (review.battle) slides.push('battle');
	if (competed) {
		slides.push('competitions');
		if (allComps(review).length > 1) slides.push('comp_list');
		if (allCompEvents(review).length) slides.push('comp_events');
	}
	if (review.top_percent != null) slides.push('community');
	slides.push('persona', 'share');
	return slides;
}

/** The busiest index of a count list; the earliest wins a tie. Null when all are zero. */
export function busiestIndex(counts: number[]): number | null {
	let best: number | null = null;
	counts.forEach((n, i) => {
		if (n > 0 && (best === null || n > counts[best])) best = i;
	});
	return best;
}

/** Whole hours and the minutes left over. */
export function splitDuration(seconds: number): { hours: number; minutes: number } {
	const minutes = Math.round(seconds / 60);
	return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

/** Medals of both federations together. */
export function medalTotals(review: YearReviewData): { gold: number; silver: number; bronze: number } {
	const sum = (k: 'gold' | 'silver' | 'bronze') => (review.wca?.[k] || 0) + (review.zkt?.[k] || 0);
	return { gold: sum('gold'), silver: sum('silver'), bronze: sum('bronze') };
}

type YearEvent = NonNullable<YearReviewData['timer']>['events'][number];

/** The progress chart's lines: the monthly mean, else the monthly best; null with under two points. */
export function progressLines(event: YearEvent): { means: (number | null)[]; bests: (number | null)[] } | null {
	const points = (values: (number | null)[]) => values.filter((v) => v != null).length;
	if (points(event.month_means) < 2 && points(event.month_bests) < 2) return null;
	return { means: event.month_means, bests: event.month_bests };
}

/** The month whose mean fell the most against the month with a mean before it. */
export function biggestDrop(means: (number | null)[]): { month: number; drop: number } | null {
	let prev: number | null = null;
	let best: { month: number; drop: number } | null = null;
	means.forEach((mean, i) => {
		if (mean == null) return;
		if (prev != null && prev - mean > 0 && (!best || prev - mean > best.drop)) best = { month: i + 1, drop: prev - mean };
		prev = mean;
	});
	return best;
}

/** A calendar day's shade, 0 (none) to 4, by where its count sits among the active days. */
export function calendarLevels(counts: number[]): number[] {
	const active = counts.filter((n) => n > 0).sort((a, b) => a - b);
	if (!active.length) return counts.map(() => 0);
	const q = (p: number) => active[Math.min(active.length - 1, Math.floor(p * active.length))];
	const bars = [q(0.25), q(0.5), q(0.75)];
	return counts.map((n) => (n <= 0 ? 0 : 1 + bars.filter((bar) => n > bar).length));
}

export type CompSource = 'WCA' | 'ZKT';
export type YearComp = NonNullable<YearReviewData['wca']>['comps'][number] & { source: CompSource };
export type YearCompEventRow = NonNullable<YearReviewData['wca']>['events'][number] & { source: CompSource };

/** Both federations' competitions, newest first. */
export function allComps(review: YearReviewData): YearComp[] {
	const tag = (source: CompSource, list?: NonNullable<YearReviewData['wca']>['comps']) => (list || []).map((c) => ({ ...c, source }));
	return [...tag('WCA', review.wca?.comps), ...tag('ZKT', review.zkt?.comps)].sort((a, b) => b.date.localeCompare(a.date));
}

/** Both federations' best results per event, WCA first. */
export function allCompEvents(review: YearReviewData): YearCompEventRow[] {
	const tag = (source: CompSource, list?: NonNullable<YearReviewData['wca']>['events']) => (list || []).map((e) => ({ ...e, source }));
	return [...tag('WCA', review.wca?.events), ...tag('ZKT', review.zkt?.events)].filter((e) => e.single || e.average);
}

/** Which of five solves an Ao5 drops: the best and the worst (a DNF is the worst). */
export function trimmedIndexes(solves: number[]): Set<number> {
	if (solves.length < 3) return new Set();
	const value = (v: number) => (v < 0 ? Infinity : v);
	let lo = 0;
	let hi = 0;
	solves.forEach((v, i) => {
		if (value(v) < value(solves[lo])) lo = i;
		if (value(v) > value(solves[hi])) hi = i;
	});
	return new Set([lo, hi === lo ? (lo + 1) % solves.length : hi]);
}
