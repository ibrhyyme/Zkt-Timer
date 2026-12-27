/**
 * The rows of a category page's case table: each case with its times and mark on this device,
 * the filters with their counts, sorting by a column, and the list the table draws (group heads
 * and rows). React free; the statistics come from the same readers as the menu's summary.
 */
import type {LearnedStatus, TrainerSolveRecord} from '../../components/trainer/types';
import {getBestTime, getLastTimes, getLearnedStatus, rollingAo5} from '../../components/trainer/hooks/useAlgorithmData';
import {slowOnes} from './study_summary';
import type {LibraryCase} from './study_summary';
import {isHiddenSubset} from './subset_label';

export const F2L_SLOTS = ['front_right', 'front_left', 'back_right', 'back_left'] as const;
export type F2LSlot = (typeof F2L_SLOTS)[number];

export interface CaseRow extends LibraryCase {
	/** The name without its slot: "F2L 1". */
	label: string;
	slot: F2LSlot | null;
	best: number | null;
	ao5: number | null;
	solves: number;
	/** Time of the last solve, null when never solved (or only before solves had a time). */
	last: number | null;
	status: LearnedStatus;
	/** Its Ao5 is above the category's average, as in the menu's slowest cases. */
	slow: boolean;
}

export type StatusFilter = 'all' | 'todo' | 'learning' | 'learned' | 'slow';
export const STATUS_FILTERS: StatusFilter[] = ['all', 'todo', 'learning', 'learned', 'slow'];

export type SortColumn = 'best' | 'ao5' | 'solves' | 'last' | 'status';
export interface CaseSort {
	column: SortColumn;
	desc: boolean;
}

export type TableItem =
	| {kind: 'group'; subset: string; rows: CaseRow[]; learned: number}
	| {kind: 'case'; row: CaseRow};

const SLOT_NAME = /^(.+) - (Front|Back) (Right|Left)$/;

/** "F2L 1 - Front Right" as its number and its slot. Other names have no slot. */
export function splitCaseName(name: string): {label: string; slot: F2LSlot | null} {
	const match = SLOT_NAME.exec(name);
	if (!match) return {label: name, slot: null};
	return {label: match[1], slot: `${match[2]}_${match[3]}`.toLowerCase() as F2LSlot};
}

/** The name in the reader's language: "F2L 1 (Front Right)". */
export function caseTitle(name: string, t: (key: string) => string): string {
	const {label, slot} = splitCaseName(name);
	return slot ? `${label} (${t(`trainer.f2l_slot_${slot}`)})` : label;
}

function readRecords(algId: string): TrainerSolveRecord[] {
	try {
		return getLastTimes(algId);
	} catch {
		// One unreadable record must not take the page down.
		return [];
	}
}

/** `cases`: the cases of one category (libraryCases). */
export function caseRows(cases: LibraryCase[]): CaseRow[] {
	const rows = cases.map((info) => {
		const records = readRecords(info.algId);
		return {
			...info,
			...splitCaseName(info.name),
			best: getBestTime(info.algId),
			ao5: rollingAo5(records, records.length - 1),
			solves: records.length,
			last: records.reduce<number | null>((last, {ts}) => (ts ? Math.max(last ?? 0, ts) : last), null),
			status: getLearnedStatus(info.algId),
			slow: false,
		};
	});
	for (const row of slowOnes(rows)) row.slow = true;
	return rows;
}

function hasStatus(row: CaseRow, filter: StatusFilter): boolean {
	switch (filter) {
		case 'todo':
			return row.status === 0;
		case 'learning':
			return row.status === 1;
		case 'learned':
			return row.status === 2;
		case 'slow':
			return row.slow;
		default:
			return true;
	}
}

export function statusCounts(rows: CaseRow[]): Record<StatusFilter, number> {
	return Object.fromEntries(
		STATUS_FILTERS.map((filter) => [filter, rows.filter((row) => hasStatus(row, filter)).length])
	) as Record<StatusFilter, number>;
}

export interface CaseFilter {
	status: StatusFilter;
	/** Groups to show. None picked shows all. */
	subsets: string[];
	slot: F2LSlot | null;
}

export function filterRows(rows: CaseRow[], {status, subsets, slot}: CaseFilter): CaseRow[] {
	const picked = new Set(subsets);
	return rows.filter(
		(row) => hasStatus(row, status) && (!picked.size || picked.has(row.subset)) && (!slot || row.slot === slot)
	);
}

/** Fastest first for times, most and latest first for the rest; the second press turns it round. */
const FIRST_DESC: Record<SortColumn, boolean> = {best: false, ao5: false, solves: true, last: true, status: true};

export function nextSort(sort: CaseSort | null, column: SortColumn): CaseSort | null {
	const first = FIRST_DESC[column];
	if (sort?.column !== column) return {column, desc: first};
	return sort.desc === first ? {column, desc: !first} : null;
}

/** Cases without a value stay at the end either way; equal ones keep the library's order. */
export function sortRows(rows: CaseRow[], sort: CaseSort | null): CaseRow[] {
	if (!sort) return rows;
	const {column, desc} = sort;
	return [...rows].sort((a, b) => {
		const x = a[column];
		const y = b[column];
		if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
		return desc ? y - x : x - y;
	});
}

/** The groups a filter or a heading can name, in the library's order. A lone group says nothing. */
export function namedSubsets(rows: CaseRow[]): {subset: string; count: number}[] {
	const counts = new Map<string, number>();
	for (const {subset} of rows) if (!isHiddenSubset(subset)) counts.set(subset, (counts.get(subset) ?? 0) + 1);
	return counts.size > 1 ? [...counts].map(([subset, count]) => ({subset, count})) : [];
}

/** Whether the table has group heads: ZBLS has 42 groups of one case each. */
export function hasGroupHeads(rows: CaseRow[]): boolean {
	const groups = namedSubsets(rows).length;
	return groups > 0 && rows.length >= groups * 2;
}

export function tableItems(rows: CaseRow[], grouped: boolean): TableItem[] {
	if (!grouped) return rows.map((row) => ({kind: 'case', row}));
	const items: TableItem[] = [];
	let group: Extract<TableItem, {kind: 'group'}> | null = null;
	for (const row of rows) {
		if (group?.subset !== row.subset) {
			group = {kind: 'group', subset: row.subset, rows: [], learned: 0};
			items.push(group);
		}
		group!.rows.push(row);
		if (row.status === 2) group!.learned++;
		items.push({kind: 'case', row});
	}
	return items;
}

/** Case times of the trainer: always with thousandths, "-" when there is none. */
export function formatCaseTime(ms: number | null): string {
	if (!ms) return '-';
	return `${Math.floor(ms / 1000)}.${String(Math.floor(ms % 1000)).padStart(3, '0')}`;
}
