import type {AlgorithmSubset} from '../../../components/trainer/types';
import {addTime} from '../../../components/trainer/hooks/useAlgorithmData';
import {algToId} from '../algorithm_engine';
import {libraryCases, studySummary} from '../study_summary';

const data = new Map<string, string>();
const originalStorage = (global as any).localStorage;
beforeAll(() => {
	(global as any).localStorage = {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => void data.set(key, value),
	};
});
afterAll(() => {
	(global as any).localStorage = originalStorage;
});
beforeEach(() => data.clear());

const SHARED = "R U R' U' R U R'";
const group = (...algs: [string, string][]): AlgorithmSubset[] => [
	{subset: 'g', algorithms: algs.map(([name, algorithm]) => ({name, algorithm}))},
];
const LIBRARY = {
	PLL: group(['Y', SHARED], ['T', 'R U F'], ['H', 'R U F2'], ['Z', "R U F'"]),
	'2-Look PLL': group(['No Matching', SHARED], ['Solved', 'L U L']),
	OLL: group(['1', 'F R U'], ['2', 'F R U2'], ['3', "F R U'"]),
	'2x2 CLL': group(['A', 'F U F'], ['B', 'F U2 F']),
};
const CASES = libraryCases(LIBRARY);

const NOW = new Date(2026, 11, 26, 15, 0).getTime();
const solves = (alg: string, times: number[], ts = NOW, extra = {}) =>
	data.set('trainer_LastTimes-' + algToId(alg), JSON.stringify(times.map((t) => ({t, ts, ...extra}))));
const five = (alg: string, time: number, ts?: number) => solves(alg, Array(5).fill(time), ts);
const addTimeAt = (alg: string, time: number, ts: number) => {
	const clock = jest.spyOn(Date, 'now').mockReturnValue(ts);
	addTime(algToId(alg), time);
	clock.mockRestore();
};
const mark = (alg: string, status: number) => data.set('trainer_Learned-' + algToId(alg), String(status));
const slowNames = () => studySummary(CASES, NOW).slow.map((s) => `${s.card.category} ${s.card.name}`);

describe('studySummary', () => {
	it('is all zero for someone who never studied', () => {
		const s = studySummary(CASES, NOW);
		expect([s.days, s.learned, s.learning, s.slow]).toEqual([[0, 0, 0, 0, 0, 0, 0], 0, 0, []]);
		expect(s.categories.OLL).toEqual({learned: 0, learning: 0, lastStudied: null});
	});

	it('days change at local midnight and only the last seven count', () => {
		const at = (day: number, h: number, m: number) => new Date(2026, 11, day, h, m).getTime();
		solves('R U F', [1], at(26, 0, 0));
		solves('R U F2', [1, 1], at(25, 23, 59));
		solves("R U F'", [1], at(20, 0, 0));
		solves('F R U', [1], at(19, 23, 59));
		expect(studySummary(CASES, NOW).days).toEqual([1, 0, 0, 0, 0, 2, 1]);
	});

	it('says "at least" when a case filled its kept solves within the week', () => {
		const count = () => {
			const {days, daysAtLeast} = studySummary(CASES, NOW);
			return [days[6], daysAtLeast];
		};
		solves('R U F', Array(99).fill(1000));
		expect(count()).toEqual([99, false]);
		addTimeAt('R U F', 1000, NOW);
		addTimeAt('R U F', 1000, NOW);
		expect(count()).toEqual([100, true]);
		// The oldest kept solve is from before the week: nothing of the week was dropped.
		const records = JSON.parse(data.get('trainer_LastTimes-' + algToId('R U F'))!);
		records[0].ts = new Date(2026, 11, 19).getTime();
		data.set('trainer_LastTimes-' + algToId('R U F'), JSON.stringify(records));
		expect(count()).toEqual([99, false]);
	});

	it('an algorithm two cases share counts once in the totals and for each category', () => {
		solves(SHARED, [1000, 1000]);
		mark(SHARED, 2);
		mark('F R U', 1);
		const s = studySummary(CASES, NOW);
		expect([s.days[6], s.learned, s.learning]).toEqual([2, 1, 1]);
		expect([s.categories.PLL.learned, s.categories['2-Look PLL'].learned]).toEqual([1, 1]);
		expect(s.categories.OLL).toEqual({learned: 0, learning: 1, lastStudied: null});
	});

	it('a shared algorithm makes only the category solved most a studied one', () => {
		const studied = () => {
			const {categories} = studySummary(CASES, NOW);
			return Object.keys(categories).filter((name) => categories[name].lastStudied !== null);
		};
		solves(SHARED, [1]);
		solves('L U L', [1]);
		expect(studied()).toEqual(['2-Look PLL']);
		data.delete('trainer_LastTimes-' + algToId('L U L'));
		solves('R U F', [1]);
		solves('R U F2', [1]);
		expect(studied()).toEqual(['PLL']);
	});

	it('the last study of a category is its newest solve', () => {
		solves('F R U', [1], NOW - 5000);
		solves('F R U2', [1], NOW - 1000);
		expect(studySummary(CASES, NOW).categories.OLL.lastStudied).toBe(NOW - 1000);
	});

	it('slow: above its own category, by Ao5, each algorithm once', () => {
		five(SHARED, 5000);
		five('R U F', 2000);
		five('L U L', 1000);
		five('F R U', 1500);
		five('F R U2', 1000);
		five('F U F', 9000);
		five('F U2 F', 3000);
		// The shared one (5000) is slow in both; its place is 2-Look PLL, solved whole. T (2000) is
		// not slow: PLL's mean is 3500.
		expect(slowNames()).toEqual(['2x2 CLL A', '2-Look PLL No Matching', 'OLL 1']);
	});

	it('slow needs an Ao5, slowest first', () => {
		solves('F R U2', [9000, 9000, 9000, 9000]);
		solves("F R U'", Array(5).fill(9000), NOW, {dnf: true});
		five('F R U', 1000);
		expect(slowNames()).toEqual([]);
		const many = libraryCases({PLL: group(...Array.from({length: 12}, (_, i): [string, string] => [String(i), 'R' + ' U F'.repeat(i + 1)]))});
		many.forEach((c, i) => five(c.algorithm, 1000 + i * 100));
		expect(studySummary(many, NOW).slow.map((s) => s.card.name)).toEqual(['11', '10', '9', '8', '7', '6']);
	});

	it('an unreadable record does not break the summary', () => {
		data.set('trainer_LastTimes-' + algToId('F R U'), '[{');
		solves('F R U2', [1]);
		expect(studySummary(CASES, NOW).days[6]).toBe(1);
	});
});
