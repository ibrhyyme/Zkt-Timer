import {
	allComps,
	biggestDrop,
	buildYearSlides,
	busiestIndex,
	calendarLevels,
	isYearReviewSeason,
	medalTotals,
	progressLines,
	splitDuration,
	trimmedIndexes,
	YearReviewData,
} from '../slides';

const months = (n: number) => Array.from({ length: 12 }, (_, i) => (i === 2 ? n : 0));

function review(over: Partial<YearReviewData> = {}): YearReviewData {
	return {
		year: 2026,
		timer: null,
		wca: null,
		zkt: null,
		battle: null,
		top_percent: null,
		solvers: 100,
		persona: 'steady',
		...over,
	} as YearReviewData;
}

const timer = {
	total_solves: 40,
	total_seconds: 600,
	dnf_count: 0,
	active_days: 3,
	longest_streak: 2,
	busiest_day: '2026-03-02',
	busiest_day_count: 20,
	months: months(40),
	hours: new Array(24).fill(0),
	weekdays: new Array(7).fill(0),
	events: [
		{
			event: '333',
			count: 40,
			best_single: 9.1,
			best_ao5: null,
			pb_singles: 0,
			month_means: months(0).map((_, i) => (i === 2 ? 11 : i === 3 ? 10 : null)),
			month_bests: new Array(12).fill(null),
		},
	],
	best_solve: null,
	smart_solves: 0,
	smart_turns: 0,
	trainer_solves: 0,
} as unknown as YearReviewData['timer'];

const comp = (name: string, date: string) => ({ name, date, gold: 0, silver: 0, bronze: 0, pbs: 0, records: 0 });
const fed = {
	competitions: 2,
	solves: 20,
	gold: 1,
	silver: 0,
	bronze: 2,
	records: 0,
	pb_events: 1,
	first_year: true,
	names: ['A'],
	comps: [comp('B', '2026-05-01'), comp('A', '2026-02-01')],
	events: [{ event: '333', single: '9.00', average: null, final_pos: 1 }],
};

describe('year review slides', () => {
	it('shows one empty card for a year with nothing in it', () => {
		expect(buildYearSlides(review())).toEqual(['empty']);
	});

	it('leaves out what a timer-only year does not have', () => {
		expect(buildYearSlides(review({ timer }))).toEqual(['intro', 'total', 'calendar', 'months', 'clock', 'progress', 'persona', 'share']);
	});

	it('gives a competitor with no timer solves their competitions', () => {
		expect(buildYearSlides(review({ wca: fed as any }))).toEqual(['intro', 'competitions', 'comp_list', 'comp_events', 'persona', 'share']);
	});

	it('adds smart, battle and community cards when there is data', () => {
		const slides = buildYearSlides(
			review({
				timer: {
					...timer,
					smart_solves: 5,
					trainer_solves: 3,
					best_solve: { event: '333' },
					events: [{ ...timer.events[0], best_ao5: 10 }, { ...timer.events[0], event: '222' }],
				} as any,
				battle: { matches: 4, wins: 2 } as any,
				zkt: fed as any,
				top_percent: 10,
			})
		);
		expect(slides).toEqual([
			'intro',
			'total',
			'calendar',
			'events',
			'months',
			'clock',
			'best',
			'averages',
			'progress',
			'smart',
			'trainer',
			'battle',
			'competitions',
			'comp_list',
			'comp_events',
			'community',
			'persona',
			'share',
		]);
	});

	it('adds medals of both federations', () => {
		expect(medalTotals(review({ wca: fed as any, zkt: fed as any }))).toEqual({ gold: 2, silver: 0, bronze: 4 });
	});

	it('finds the busiest slot and splits a duration', () => {
		expect(busiestIndex([0, 3, 5, 5])).toBe(2);
		expect(busiestIndex([0, 0])).toBeNull();
		expect(splitDuration(3 * 3600 + 25 * 60)).toEqual({ hours: 3, minutes: 25 });
	});

	it('needs two points for a progress line and finds the biggest monthly drop', () => {
		expect(progressLines({ month_means: [12, null], month_bests: [9, null] } as any)).toBeNull();
		expect(progressLines({ month_means: [12, 11], month_bests: [] } as any)).not.toBeNull();
		const drop = biggestDrop([12, null, 11.5, 10, 10.4, 9.2]);
		expect(drop.month).toBe(4);
		expect(drop.drop).toBeCloseTo(1.5);
		expect(biggestDrop([10, 11])).toBeNull();
	});

	it('shades calendar days by quartile and keeps empty days empty', () => {
		expect(calendarLevels([0, 1, 2, 3, 4, 5, 6, 7, 8])).toEqual([0, 1, 1, 1, 2, 2, 3, 3, 4]);
		expect(calendarLevels([0, 0])).toEqual([0, 0]);
	});

	it('marks the best and worst of five, a DNF as the worst', () => {
		expect([...trimmedIndexes([10, 9, -1, 11, 12])].sort()).toEqual([1, 2]);
		expect(trimmedIndexes([10, 10, 10, 10, 10]).size).toBe(2);
	});

	it('merges both federations newest first', () => {
		const list = allComps(review({ wca: fed as any, zkt: { ...fed, comps: [comp('Z', '2026-03-01')] } as any }));
		expect(list.map((c) => `${c.source}:${c.name}`)).toEqual(['WCA:B', 'ZKT:Z', 'WCA:A']);
	});

	it('closes the season on 1 February', () => {
		expect(isYearReviewSeason(Date.UTC(2027, 0, 31, 23))).toBe(true);
		expect(isYearReviewSeason(Date.UTC(2027, 1, 1))).toBe(false);
	});
});
