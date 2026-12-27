import {algToId} from '../algorithm_engine';
import {libraryCases} from '../study_summary';
import {
	caseRows,
	filterRows,
	formatCaseTime,
	hasGroupHeads,
	namedSubsets,
	nextSort,
	sortRows,
	caseTitle,
	splitCaseName,
	statusCounts,
	tableItems,
} from '../case_rows';
import type {CaseSort} from '../case_rows';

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

const CASES = libraryCases({
	F2L: [
		{
			subset: 'Free Pairs',
			algorithms: [
				{name: 'F2L 1 - Front Right', algorithm: "U R U' R'"},
				{name: 'F2L 1 - Back Left', algorithm: "U L U' L'"},
			],
		},
		{
			subset: 'Connected Pairs',
			algorithms: [
				{name: 'F2L 5 - Front Right', algorithm: 'R U R2'},
				{name: 'F2L 6 - Front Right', algorithm: 'R U2 R2'},
			],
		},
	],
});
const solve = (i: number, times: number[], ts?: number) => {
	data.set('trainer_LastTimes-' + CASES[i].algId, JSON.stringify(times.map((t) => (ts ? {t, ts} : {t}))));
	data.set('trainer_Best-' + CASES[i].algId, String(Math.min(...times)));
};
const mark = (i: number, status: number) => data.set('trainer_Learned-' + CASES[i].algId, String(status));
const names = (rows: {label: string}[]) => rows.map((row) => row.label);

it('reads the times, the mark and the slow flag of each case', () => {
	solve(0, [1000, 1100, 1200, 1300, 1400], 50);
	solve(2, [3000, 3000, 3000, 3000, 3000], 90);
	solve(3, [900]);
	mark(0, 2);
	const rows = caseRows(CASES);
	expect(rows[0]).toMatchObject({label: 'F2L 1', slot: 'front_right', best: 1000, ao5: 1200, solves: 5, last: 50, status: 2, slow: false});
	expect(rows[1]).toMatchObject({slot: 'back_left', best: null, ao5: null, solves: 0, last: null, status: 0, slow: false});
	expect(rows[2].slow).toBe(true);
	expect(rows[3]).toMatchObject({solves: 1, last: null, ao5: null});
});

it('keeps the page when a record cannot be read', () => {
	data.set('trainer_LastTimes-' + CASES[0].algId, '[{"t":');
	expect(caseRows(CASES)[0].solves).toBe(0);
});

it('splits only the slot names', () => {
	expect(splitCaseName('AF2L 12 - Back Right')).toEqual({label: 'AF2L 12', slot: 'back_right'});
	expect(splitCaseName('Sledge y Sledge')).toEqual({label: 'Sledge y Sledge', slot: null});
	expect(caseTitle('F2L 1 - Front Right', (key) => key)).toBe('F2L 1 (trainer.f2l_slot_front_right)');
});

it('counts and filters', () => {
	mark(0, 2);
	mark(1, 1);
	const rows = caseRows(CASES);
	expect(statusCounts(rows)).toEqual({all: 4, todo: 2, learning: 1, learned: 1, slow: 0});
	const all = {status: 'all', subsets: [], slot: null} as const;
	expect(filterRows(rows, {...all, subsets: []})).toHaveLength(4);
	expect(names(filterRows(rows, {...all, subsets: ['Connected Pairs']}))).toEqual(['F2L 5', 'F2L 6']);
	expect(names(filterRows(rows, {...all, subsets: [], slot: 'front_right', status: 'todo'}))).toEqual(['F2L 5', 'F2L 6']);
});

it('sorts up, down and back to the library order, cases without a value last', () => {
	solve(0, [2000]);
	solve(3, [1000]);
	const rows = caseRows(CASES);
	const up = nextSort(null, 'best');
	const down = nextSort(up, 'best');
	expect(names(sortRows(rows, up))).toEqual(['F2L 6', 'F2L 1', 'F2L 1', 'F2L 5']);
	expect(names(sortRows(rows, down))).toEqual(['F2L 1', 'F2L 6', 'F2L 1', 'F2L 5']);
	expect(nextSort(down, 'best')).toBeNull();
	expect(sortRows(rows, null)).toBe(rows);
	expect(nextSort(down, 'solves')).toEqual<CaseSort>({column: 'solves', desc: true});
});

it('puts a head over each group with the learned number', () => {
	mark(3, 2);
	const rows = caseRows(CASES);
	expect(hasGroupHeads(rows)).toBe(true);
	const items = tableItems(rows, true);
	expect(items.map((item) => (item.kind === 'group' ? `${item.subset} ${item.learned}/${item.rows.length}` : item.row.label))).toEqual([
		'Free Pairs 0/2', 'F2L 1', 'F2L 1', 'Connected Pairs 1/2', 'F2L 5', 'F2L 6',
	]);
	expect(tableItems(rows, false)).toHaveLength(4);
});

it('names no group when there is one, and heads none of single cases', () => {
	const one = caseRows(CASES.slice(0, 2));
	expect(namedSubsets(one)).toEqual([]);
	expect(hasGroupHeads(one)).toBe(false);
	const singles = caseRows([CASES[0], CASES[2]]);
	expect(namedSubsets(singles)).toHaveLength(2);
	expect(hasGroupHeads(singles)).toBe(false);
});

it('writes times with thousandths', () => {
	expect(formatCaseTime(2187.6)).toBe('2.187');
	expect(formatCaseTime(1005)).toBe('1.005');
	expect(formatCaseTime(null)).toBe('-');
});

it('keys the statistics as the trainer does', () => {
	expect(CASES[0].algId).toBe(algToId("U R U' R'"));
});
