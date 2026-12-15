import {
	bestRollingAverage,
	computeBattleYear,
	computeTimerYear,
	computeWcaYear,
	computeZktYear,
	eventOfBucket,
	longestStreak,
	makeLocalParts,
	pickPersona,
	priorBestsByEvent,
	ReviewSolveRow,
	safeTimeZone,
	samplePoints,
	subBar,
	topPercent,
	WcaResultRow,
	wcaResultText,
	zktSeconds,
} from '../year_review/compute';

let nextId = 0;
function solve(iso: string, time: number, extra: Partial<ReviewSolveRow> = {}): ReviewSolveRow {
	return {
		id: `s${nextId++}`,
		time,
		raw_time: time,
		dnf: false,
		plus_two: false,
		cube_type: '333',
		scramble_subset: null,
		started_at: Date.parse(iso),
		trainer_name: null,
		is_smart_cube: false,
		smart_turn_count: null,
		...extra,
	};
}

describe('year review: buckets and calendar', () => {
	it('merges 3x3 buckets but keeps WCA variants apart', () => {
		expect(eventOfBucket('333', null)).toBe('333');
		expect(eventOfBucket('333cfop', 'pll')).toBe('333');
		expect(eventOfBucket('wca', '333')).toBe('333');
		expect(eventOfBucket('wca', '333oh')).toBe('333oh');
		expect(eventOfBucket(null, null)).toBe('other');
	});

	it('reads local hours, days and weekdays in the given zone', () => {
		const local = makeLocalParts('Europe/Istanbul');
		// 2026-03-02 22:30 UTC is Tuesday 01:30 in Istanbul (UTC+3).
		expect(local(Date.parse('2026-03-02T22:30:00Z'))).toEqual({year: 2026, month: 3, day: 3, hour: 1, weekday: 1});
		// New Year's Eve 21:30 UTC is already 2027 in Istanbul.
		expect(local(Date.parse('2026-12-31T21:30:00Z')).year).toBe(2027);
	});

	it('falls back to UTC for an unknown zone', () => {
		expect(safeTimeZone('Mars/Olympus')).toBe('UTC');
		expect(safeTimeZone('Asia/Tokyo')).toBe('Asia/Tokyo');
		expect(safeTimeZone(null)).toBe('UTC');
	});

	it('finds the longest run of days, across a month end', () => {
		expect(longestStreak(['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-03'])).toBe(3);
		expect(longestStreak([])).toBe(0);
	});
});

describe('year review: averages', () => {
	it('trims one from each end and fails a window with two DNFs', () => {
		const s = (time: number, dnf = false) => ({time, dnf});
		expect(bestRollingAverage([s(10), s(12), s(11), s(30), s(9)], 5)).toBeCloseTo(11);
		expect(bestRollingAverage([s(10), s(0, true), s(11), s(0, true), s(9)], 5)).toBeNull();
		expect(bestRollingAverage([s(10), s(0, true), s(11), s(12), s(9)], 5)).toBeCloseTo(11);
		expect(bestRollingAverage([s(10)], 5)).toBeNull();
	});
});

describe('year review: timer year', () => {
	it('counts only the local year, keeps trainer solves apart and finds PBs', () => {
		const solves = [
			solve('2025-12-31T12:00:00Z', 5), // last year: not counted
			solve('2026-01-01T10:00:00Z', 14),
			solve('2026-01-01T11:00:00Z', 12),
			solve('2026-01-02T10:00:00Z', 15, {dnf: true}),
			solve('2026-01-03T10:00:00Z', 11),
			solve('2026-01-03T10:05:00Z', 30, {trainer_name: 'PLL'}),
			solve('2026-01-04T10:00:00Z', 40, {cube_type: '444'}),
		];
		const stats = computeTimerYear(2026, 'UTC', solves, new Map([['333', 13]]))!;
		expect(stats.total_solves).toBe(5);
		expect(stats.trainer_solves).toBe(1);
		expect(stats.dnf_count).toBe(1);
		expect(stats.active_days).toBe(4);
		expect(stats.longest_streak).toBe(4);
		expect(stats.busiest_day).toBe('2026-01-01');
		expect(stats.busiest_day_count).toBe(2);
		expect(stats.months[0]).toBe(5);
		expect(stats.events[0]).toMatchObject({event: '333', count: 4, best_single: 11, pb_singles: 2});
		expect(stats.events[1]).toMatchObject({event: '444', count: 1});
		expect(stats.first_solve_day).toBe('2026-01-01');
	});

	it('never takes a stray tap for a best, but still counts it as a solve', () => {
		const solves = [solve('2026-04-01T10:00:00Z', 0.13), solve('2026-04-01T10:01:00Z', 9.5), solve('2026-04-01T10:02:00Z', 8.7)];
		const stats = computeTimerYear(2026, 'UTC', solves, new Map())!;
		expect(stats.total_solves).toBe(3);
		expect(stats.events[0]).toMatchObject({event: '333', count: 3, best_single: 8.7, pb_singles: 1});
		expect(priorBestsByEvent([{cube_type: '333', scramble_subset: null, best: 0.5}]).has('333')).toBe(false);
	});

	it('counts the first solve of a new event as the bar, not as a PB', () => {
		const solves = [solve('2026-02-01T10:00:00Z', 20), solve('2026-02-02T10:00:00Z', 18)];
		const stats = computeTimerYear(2026, 'UTC', solves, new Map())!;
		expect(stats.events[0].pb_singles).toBe(1);
	});

	it('takes the progress line from the first and last month with enough solves', () => {
		const solves: ReviewSolveRow[] = [];
		for (let i = 0; i < 10; i++) solves.push(solve(`2026-01-${String(i + 1).padStart(2, '0')}T10:00:00Z`, 20));
		for (let i = 0; i < 3; i++) solves.push(solve(`2026-05-0${i + 1}T10:00:00Z`, 5)); // too few
		for (let i = 0; i < 10; i++) solves.push(solve(`2026-11-${String(i + 1).padStart(2, '0')}T10:00:00Z`, 15));
		const e = computeTimerYear(2026, 'UTC', solves, new Map())!.events[0];
		expect([e.first_month, e.first_month_mean, e.last_month, e.last_month_mean]).toEqual([1, 20, 11, 15]);
	});

	it('takes the best TPS only from believable smart solves', () => {
		const solves = [
			solve('2026-03-01T10:00:00Z', 10, {is_smart_cube: true, smart_turn_count: 60}),
			solve('2026-03-01T10:01:00Z', 1, {is_smart_cube: true, smart_turn_count: 30}), // too short
			solve('2026-03-01T10:02:00Z', 10, {is_smart_cube: true, smart_turn_count: 5}), // too few moves
		];
		const stats = computeTimerYear(2026, 'UTC', solves, new Map())!;
		expect(stats.smart_solves).toBe(3);
		expect(stats.smart_turns).toBe(95);
		expect(stats.best_tps).toBeCloseTo(6);
	});

	it('is null for a year with nothing in it', () => {
		expect(computeTimerYear(2026, 'UTC', [solve('2025-06-01T10:00:00Z', 10)], new Map())).toBeNull();
	});

	it('draws the year: month means and bests, sub-X bars, the best Ao5, days and sittings', () => {
		const solves: ReviewSolveRow[] = [];
		// January: ten solves at 12 s, one minute apart (one sitting).
		for (let i = 0; i < 10; i++) solves.push(solve(`2026-01-05T10:${String(i).padStart(2, '0')}:00Z`, 12));
		// March: 10.5, then a 9.8 (sub-10), then 8.9 (sub-9), with a +2 in between.
		solves.push(solve('2026-03-01T10:00:00Z', 10.5));
		solves.push(solve('2026-03-02T10:00:00Z', 11, {plus_two: true}));
		solves.push(solve('2026-03-03T10:00:00Z', 9.8));
		solves.push(solve('2026-03-04T10:00:00Z', 8.9));
		const stats = computeTimerYear(2026, 'UTC', solves, new Map([['333', 11.5]]))!;
		const e = stats.events[0];
		expect(e.month_means[0]).toBeCloseTo(12);
		expect(e.month_means[2]).toBeNull(); // four solves: too few for a mean
		expect(e.month_bests[2]).toBe(8.9);
		expect(e.month_bests[1]).toBeNull();
		expect(e.milestones).toEqual([
			{seconds: 11, day: '2026-03-01'},
			{seconds: 10, day: '2026-03-03'},
			{seconds: 9, day: '2026-03-04'},
		]);
		expect(e.best_single_day).toBe('2026-03-04');
		expect(e.best_ao5_solves).toEqual([12, 10.5, 11, 9.8, 8.9]);
		expect(e.best_ao5_day).toBe('2026-03-04');
		expect(e.mean).toBeCloseTo((120 + 10.5 + 11 + 9.8 + 8.9) / 14);
		expect(stats.plus_two_count).toBe(1);
		expect(stats.day_counts).toHaveLength(365);
		expect(stats.day_counts[4]).toBe(10);
		expect(stats.day_counts[59]).toBe(1); // March 1st
		expect(stats.longest_session_solves).toBe(10);
		expect(stats.longest_session_minutes).toBe(9);
		expect(stats.best_solve_id).toBe(solves[13].id);
	});

	it('puts a time under its round bar', () => {
		expect(subBar(9.8)).toBe(10);
		expect(subBar(10)).toBe(11);
		expect(subBar(23.4)).toBe(25);
		expect(subBar(95)).toBe(100);
		expect(subBar(185)).toBe(210);
	});

	it('keeps the lowest prior best per event', () => {
		const bests = priorBestsByEvent([
			{cube_type: '333', scramble_subset: null, best: 12},
			{cube_type: 'wca', scramble_subset: '333', best: 10},
			{cube_type: '222', scramble_subset: null, best: null},
		]);
		expect(bests.get('333')).toBe(10);
		expect(bests.has('222')).toBe(false);
	});
});

describe('year review: community', () => {
	it('puts the most active solver in the top 1%', () => {
		const counts = Array.from({length: 200}, (_, i) => i + 1);
		expect(topPercent(counts, 200)).toBe(1);
		expect(topPercent(counts, 100)).toBe(51);
		expect(topPercent(counts, 0)).toBeNull();
		expect(topPercent([], 10)).toBeNull();
	});
});

describe('year review: competitions', () => {
	const row = (over: Partial<WcaResultRow>): WcaResultRow => ({
		competition_id: 'A2026',
		competition_name: 'A Open 2026',
		competition_date: '2026-05-10',
		event_id: '333',
		round_type_id: 'f',
		pos: 1,
		best: 900,
		average: 1000,
		attempts: [900, 1000, 1100, -1, 1000],
		...over,
	});

	it('counts WCA competitions, medals, records and PB events of the year', () => {
		const stats = computeWcaYear(2026, [
			row({}),
			row({event_id: '222', round_type_id: '1', pos: 2, best: 300, average: 400, regional_single_record: 'NR'}),
			row({competition_id: 'B2026', competition_name: 'B Open 2026', competition_date: '2026-09-01', pos: 3, best: 1200}),
			row({competition_id: 'C2025', competition_date: '2025-04-01', best: 800, average: 1100}),
		])!;
		expect(stats.competitions).toBe(2);
		expect(stats.gold).toBe(1);
		expect(stats.silver).toBe(0); // second place outside a final is no medal
		expect(stats.bronze).toBe(1);
		expect(stats.records).toBe(1);
		// 333: average 1000 beat 1100 (single did not); 222 is new.
		expect(stats.pb_events).toBe(2);
		expect(stats.first_year).toBe(false);
		expect(stats.names).toEqual(['B Open 2026', 'A Open 2026']);
		expect(stats.solves).toBe(15);
	});

	it('tells what each WCA competition brought and the best result per event', () => {
		const stats = computeWcaYear(2026, [
			row({competition_id: 'C2025', competition_date: '2025-04-01', best: 1000, average: 1200}),
			row({best: 950, average: 1250, pos: 2}),
			row({competition_id: 'B2026', competition_name: 'B Open 2026', competition_date: '2026-09-01', pos: 1, best: 6234, average: 1150}),
			row({competition_id: 'B2026', competition_name: 'B Open 2026', competition_date: '2026-09-01', event_id: '333fm', round_type_id: 'c', pos: 4, best: 28, average: 3033}),
		])!;
		expect(stats.comps).toEqual([
			{name: 'B Open 2026', date: '2026-09-01', gold: 1, silver: 0, bronze: 0, pbs: 2, records: 0},
			{name: 'A Open 2026', date: '2026-05-10', gold: 0, silver: 1, bronze: 0, pbs: 1, records: 0},
		]);
		expect(stats.events).toEqual([
			{event: '333', single: '9.50', average: '11.50', final_pos: 1},
			{event: '333fm', single: '28', average: '30.33', final_pos: 4},
		]);
	});

	it('writes WCA results the way the WCA does', () => {
		expect(wcaResultText(987, '333', false)).toBe('9.87');
		expect(wcaResultText(6234, '333', false)).toBe('1:02.34');
		expect(wcaResultText(-1, '333', false)).toBeNull();
		// 9 solved of 10 in 58:20: DD = 99 - (9 - 1) = 91, 3500 s, 1 missed.
		expect(wcaResultText(910350001, '333mbf', false)).toBe('9/10 58:20');
	});

	it('reads ZKT result texts', () => {
		expect(zktSeconds('10.07')).toBeCloseTo(10.07);
		expect(zktSeconds('1:02.34')).toBeCloseTo(62.34);
		expect(zktSeconds('DNF')).toBeNull();
		expect(zktSeconds(null)).toBeNull();
	});

	it('takes the best ZKT result per event and the best final place', () => {
		const base = {competitionId: 'z1', competitionName: 'ZKT Bursa 2026', date: '2026-11-14'};
		const stats = computeZktYear(2026, [
			{
				eventId: '333',
				rows: [
					{...base, isFinal: false, ranking: 5, single: '10.07', average: '12.43'},
					{...base, isFinal: true, ranking: 2, single: '9.81', average: 'DNF', podium: 2},
				],
			},
		])!;
		expect(stats.events).toEqual([{event: '333', single: '9.81', average: '12.43', final_pos: 2}]);
		expect(stats.comps[0]).toMatchObject({name: 'ZKT Bursa 2026', silver: 1, pbs: 0});
	});

	it('is null without a competition in the year', () => {
		expect(computeWcaYear(2026, [row({competition_date: '2025-01-01'})])).toBeNull();
	});

	it('counts ZKT podiums, NR and PR tags and both chances', () => {
		const stats = computeZktYear(2026, [
			{
				rows: [
					{
						competitionId: 'z1',
						competitionName: 'ZKT Bursa 2026',
						date: '2026-11-14',
						podium: 1,
						singleTag: 'NR',
						averageTag: 'PR',
						solves: [{text: '9.00'}, {text: 'DNF'}, {text: 'DNS'}],
						chances: [{solves: [{text: '9.00'}, {text: '10.00'}]}, {solves: [{text: 'DNF'}, {text: '-'}]}],
					},
				],
			},
		])!;
		expect(stats).toMatchObject({competitions: 1, gold: 1, records: 1, pb_events: 1, solves: 3, first_year: true});
	});
});

describe('year review: battle', () => {
	it('finds the longest win streak and follows the 3x3 rating', () => {
		const m = (winner: string, rated = true, before = 1500, after = 1500) => ({
			side: 'A' as const,
			winner,
			rated,
			puzzle: '333',
			rating_before: before,
			rating_after: after,
		});
		const stats = computeBattleYear(
			[m('A', true, 1500, 1520), m('A', true, 1520, 1538), m('B', true, 1538, 1521), m('A', false), m('A', true, 1521, 1540), m('A', true, 1540, 1556)],
			{rating: 1556.4, peak_rating: 1556.4}
		)!;
		expect(stats).toMatchObject({matches: 6, wins: 5, longest_win_streak: 3, rating: 1556, peak_rating: 1556});
		expect(stats.rating_points).toEqual([1500, 1520, 1538, 1521, 1540, 1556]);
		expect(computeBattleYear([], null)).toBeNull();
	});

	it('samples a long line evenly, keeping both ends', () => {
		const line = Array.from({length: 100}, (_, i) => i);
		const points = samplePoints(line, 5);
		expect(points).toEqual([0, 25, 50, 74, 99]);
	});
});

describe('year review: persona', () => {
	const base = computeTimerYear(2026, 'UTC', [solve('2026-01-01T10:00:00Z', 10)], new Map())!;

	it('names a competitor first', () => {
		expect(pickPersona({timer: base, competitions: 3})).toBe('competitor');
	});

	it('falls back to steady', () => {
		expect(pickPersona({timer: base, competitions: 0})).toBe('steady');
		expect(pickPersona({timer: null, competitions: 0})).toBe('steady');
	});

	it('spots a night owl', () => {
		const solves = Array.from({length: 60}, (_, i) => solve(`2026-02-${String((i % 28) + 1).padStart(2, '0')}T23:00:00Z`, 10 + i));
		const stats = computeTimerYear(2026, 'UTC', solves, new Map([['333', 1]]))!;
		expect(pickPersona({timer: stats, competitions: 0})).toBe('night_owl');
	});
});
