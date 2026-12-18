/**
 * A solve's step breakdown in one short string, for the device's light row.
 *
 * The full rows (12 fields each, about 8 per smart solve) were three quarters of a large
 * history on the device: 200k of them for 25k smart solves, past the iPhone web view's memory
 * limit (solve-sync skill, "Whole-database saves"). Every reader that works over many solves
 * (phase averages, recognition/execution, the session steps table, Phase Analysis, the PB
 * card) needs only each step's time, recognition, move count, skip flag and case, so that is
 * all this keeps. The moves themselves come from the server when a solve is opened.
 *
 * Format v1: `1|<method>|<step>|<step>...`, steps in step_index order, each
 * `name[>parent],total_ms,recognition_ms,turns[,s[,case_set,case_key]]`, trailing empty
 * parts dropped. `s` marks a skipped step. About 190 characters for a CFOP solve against
 * about 1.8 KB as row objects. Shared so the server can send it and the device can make it.
 */

export interface StepSummaryInput {
	step_name?: string | null;
	parent_name?: string | null;
	method_name?: string | null;
	step_index?: number | null;
	total_time?: number | null;
	recognition_time?: number | null;
	turn_count?: number | null;
	skipped?: boolean | null;
	case_set?: string | null;
	case_key?: string | null;
	oll_case_key?: string | null;
	pll_case_key?: string | null;
}

/** A step row rebuilt from a summary, in the shape the readers already take. */
export interface SummaryStepRow {
	step_name: string;
	parent_name: string | null;
	method_name: string | null;
	step_index: number;
	total_time: number;
	recognition_time: number;
	turn_count: number;
	tps: number;
	skipped: boolean;
	case_set: string | null;
	case_key: string | null;
	oll_case_key: string | null;
	pll_case_key: string | null;
}

const VERSION = '1';
// Characters the format itself uses; a name or key holding one is left out, not mangled.
const RESERVED = /[|,>]/;

function ms(seconds: number | null | undefined): number {
	return seconds != null && isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
}

function clean(value: string | null | undefined): string {
	return value && !RESERVED.test(value) ? value : '';
}

/** The summary of a solve's steps; null when there are none worth keeping. */
export function encodeStepSummary(steps: StepSummaryInput[] | null | undefined): string | null {
	if (!Array.isArray(steps) || !steps.length) return null;
	const sorted = [...steps]
		.filter((s) => s && clean(s.step_name))
		.sort((a, b) => (a.step_index ?? 0) - (b.step_index ?? 0));
	if (!sorted.length) return null;

	const method = clean(sorted.find((s) => s.method_name)?.method_name);
	const parts = sorted.map((s) => {
		const parent = clean(s.parent_name);
		let caseSet = clean(s.case_set);
		let caseKey = clean(s.case_key);
		if (!caseKey && clean(s.oll_case_key)) {
			caseSet = 'oll';
			caseKey = clean(s.oll_case_key);
		} else if (!caseKey && clean(s.pll_case_key)) {
			caseSet = 'pll';
			caseKey = clean(s.pll_case_key);
		}
		const fields = [
			parent ? `${s.step_name}>${parent}` : String(s.step_name),
			String(ms(s.total_time)),
			String(ms(s.recognition_time)),
			String(Math.max(0, Math.round(s.turn_count || 0))),
			s.skipped ? 's' : '',
			caseKey ? caseSet : '',
			caseKey,
		];
		while (fields.length > 4 && !fields[fields.length - 1]) fields.pop();
		return fields.join(',');
	});
	return [VERSION, method, ...parts].join('|');
}

/**
 * The step rows a summary stands for; an empty list for a missing or unreadable one.
 * Walks the string with indexOf rather than splitting it whole: readers decode a whole
 * history at once, and this halved the time for 25k solves.
 */
export function decodeStepSummary(summary: string | null | undefined): SummaryStepRow[] {
	const rows: SummaryStepRow[] = [];
	if (!summary || typeof summary !== 'string') return rows;
	const versionEnd = summary.indexOf('|');
	if (versionEnd < 0 || summary.slice(0, versionEnd) !== VERSION) return rows;
	const methodEnd = summary.indexOf('|', versionEnd + 1);
	if (methodEnd < 0) return rows;
	const method = summary.slice(versionEnd + 1, methodEnd) || null;

	let start = methodEnd + 1;
	while (start < summary.length) {
		let end = summary.indexOf('|', start);
		if (end < 0) end = summary.length;
		const f = summary.slice(start, end).split(',');
		start = end + 1;
		const head = f[0];
		const gt = head.indexOf('>');
		const name = gt < 0 ? head : head.slice(0, gt);
		if (!name) continue;
		const total = (Number(f[1]) || 0) / 1000;
		const turns = Number(f[3]) || 0;
		const caseSet = f[5] || null;
		const caseKey = f[6] || null;
		rows.push({
			step_name: name,
			parent_name: gt < 0 ? null : head.slice(gt + 1) || null,
			method_name: method,
			step_index: rows.length,
			total_time: total,
			recognition_time: (Number(f[2]) || 0) / 1000,
			turn_count: turns,
			// The server's rounding (solve_steps.ts buildStep).
			tps: turns && total > 0 ? Math.floor((turns / total) * 100) / 100 : 0,
			skipped: f[4] === 's',
			case_set: caseSet,
			case_key: caseKey,
			oll_case_key: caseSet === 'oll' ? caseKey : null,
			pll_case_key: caseSet === 'pll' ? caseKey : null,
		});
	}
	return rows;
}
