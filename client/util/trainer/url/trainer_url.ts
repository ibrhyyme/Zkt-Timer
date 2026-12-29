/**
 * Trainer URL vocabulary: pure (React free, testable) path and query parse/serialize.
 *
 * URL backbone: `/trainer/{entry}/{sub}`
 *   entry: modes | algorithms | sets | community | recognition | efficiency | oll-to-pll | endless-<category>
 *          | endless-set (?set=<code>)
 *          (none = hub)
 *   Hub (two cards, Trainers and Algorithm Sets):
 *     /trainer                           hub
 *     /trainer/modes                     Trainers: Algorithm Trainer, PLL Recognition, Cross and XCross
 *   Algorithm Trainer (trainer-sets 2.5):
 *     /trainer/algorithms                catalog (every category)    ?mode=smart
 *     /trainer/algorithms/<slug>         one category's page         ?mode=smart
 *     /trainer/algorithms/train          training                    ?cat=<slug> | ?set=<code>, &mode=smart
 *   The category used to be `/trainer/algorithms?cat=<slug>`; that address is rewritten to the
 *   category page (legacyAlgorithmsTarget).
 *   Algorithm Sets (their own section, not a tab of the Algorithm Trainer):
 *     /trainer/sets                      My Sets
 *     /trainer/community                 Community Sets              (?q, ?sort, ?puzzle owned by that page)
 *     /trainer/sets/<name>-<code>        one set's page (bare `<code>` still opens it)
 *     /trainer/sets/<name>-<code>/add    its algorithm picker
 *   The code finds the set and is the secret of a link-only share; the name slug in front only
 *   makes the link readable (shared/url_slug.ts) and is ignored on the way in.
 *   Legacy `/trainer/standard[/train]`, `/trainer/smart[/train]`, `/trainer/algorithms/sets` and
 *   `/trainer/algorithms/community` still parse so an old address inside the app is rewritten
 *   instead of breaking (legacyAlgorithmsTarget); the server answers them with a 301.
 *   The study mode (Standard / Smart Cube) is NOT a path segment: `?mode=smart`, else the
 *   remembered `lastMode` (see util/trainer/study_mode.ts).
 *   recognition / efficiency: `sub` is their own sub-view segment.
 */
import type {DrillMode, StudyMode, TrainerMode, TrainerView} from '../../../components/trainer/types';
import type {RecognitionView} from '../../../components/trainer/recognition/types';
import type {EfficiencyView} from '../../../components/trainer/efficiency/types';
import {isDrillMode} from '../../../components/trainer/drills/drill_modes';
import {idFromSlugWithId, slugWithId} from '../../../../shared/url_slug';
import {LANGUAGE_QUERY_PARAM} from '../../../../shared/seo_language';

export type TrainerEntry = 'modes' | 'algorithms' | 'sets' | 'community' | 'recognition' | 'efficiency' | 'csp-trace' | DrillMode;

/** Entries that are their own TrainerMode (each manages its sub-views). */
const MODE_ENTRIES: readonly TrainerMode[] = ['recognition', 'efficiency', 'csp-trace'];
const LEGACY_STUDY_ENTRIES: readonly StudyMode[] = ['standard', 'smart'];

export const HUB_PATH = '/trainer';
export const MODES_PATH = '/trainer/modes';
export const ALGORITHMS_BASE = '/trainer/algorithms';
export const SETS_BASE = '/trainer/sets';
/** My Sets is the bare sets address. */
export const MY_SETS_PATH = SETS_BASE;
export const COMMUNITY_PATH = '/trainer/community';

export type AlgorithmsSub = 'train';
const ALGORITHMS_SUBS: readonly AlgorithmsSub[] = ['train'];
/** Old Algorithm Trainer tabs that became pages of their own. */
const LEGACY_ALGORITHMS_SUBS = new Map<string, string>([
	['sets', MY_SETS_PATH],
	['community', COMMUNITY_PATH],
]);

export interface ParsedTrainerPath {
	/** pathname starts with `/trainer` */
	isTrainer: boolean;
	/** known entry segment, null on landing or non-trainer paths */
	entry: TrainerEntry | null;
	/**
	 * The TrainerMode the path fixes: recognition, efficiency. Null for the Algorithm
	 * Trainer, whose study mode comes from `?mode=` / lastMode, not from the path.
	 */
	mode: TrainerMode | null;
	/** segment after the entry (sub-view); for /trainer/sets/:code the segment after the code */
	sub: string | null;
	/** `/trainer/foo`: unknown entry, for a guard redirect */
	unknownMode: boolean;
	/** `/trainer/standard*` or `/trainer/smart*`: the mode the old address meant */
	legacyMode: StudyMode | null;
	/** `/trainer/sets/:code[/add]`: the share code */
	setCode: string | null;
	/** `/trainer/algorithms/<slug>`: the category slug (not checked against the library here) */
	categorySlug: string | null;
}

const NOT_TRAINER: ParsedTrainerPath = {
	isTrainer: false,
	entry: null,
	mode: null,
	sub: null,
	unknownMode: false,
	legacyMode: null,
	setCode: null,
	categorySlug: null,
};

/** Category slugs are categoryToSlug output: lowercase letters, digits and dashes. */
const CATEGORY_SLUG = /^[a-z0-9-]{1,64}$/;

function safeDecode(segment: string): string | null {
	try {
		return decodeURIComponent(segment);
	} catch {
		return null;
	}
}

/** Longest set segment accepted: a slug (48) + dash + code (10), with room for an older shape. */
const SET_SEGMENT_MAX_LENGTH = 128;

/** What a set address needs: the code, plus the current name for the readable part. */
export interface SetPathRef {
	code: string;
	name?: string | null;
}

/** `<name slug>-<code>`, or the bare code when the name has nothing a slug can keep. */
export function setPathSegment(set: SetPathRef): string {
	return slugWithId(set.name, set.code);
}

/** The code inside a set segment (`2-look-oll-Ab3dE6gH9k` or a bare `Ab3dE6gH9k`). */
export function setCodeFromSegment(segment: string | null | undefined): string {
	return segment ? idFromSlugWithId(segment) : '';
}

/**
 * `/trainer/sets/<segment>` and `/trainer/sets/<segment>/add`. Any non-empty code is returned:
 * the set page itself says "not found" for a wrong one, which is clearer than a silent
 * redirect. `segment` is the decoded path part as written, so a page can tell whether the
 * address still names the set by its current name.
 */
export function parseSetPath(pathname: string): {code: string; add: boolean; segment: string} | null {
	const parts = (pathname || '').split('/').filter(Boolean);
	if (parts[0] !== 'trainer' || parts[1] !== 'sets' || !parts[2]) return null;
	if (parts.length > 4 || (parts[3] !== undefined && parts[3] !== 'add')) return null;
	const segment = safeDecode(parts[2]);
	if (!segment || segment.length > SET_SEGMENT_MAX_LENGTH) return null;
	const code = setCodeFromSegment(segment);
	if (!code) return null;
	return {code, add: parts[3] === 'add', segment};
}

/** Splits a pathname into the trainer backbone. Query and hash are ignored. */
export function parseTrainerPath(pathname: string): ParsedTrainerPath {
	const parts = (pathname || '').split('/').filter(Boolean); // ['trainer','algorithms','train']
	if (parts[0] !== 'trainer') return NOT_TRAINER;
	const seg = parts[1];
	if (!seg) return {...NOT_TRAINER, isTrainer: true}; // bare /trainer = hub

	if (seg === 'modes' || seg === 'community') {
		if (parts.length > 2) return {...NOT_TRAINER, isTrainer: true, unknownMode: true};
		return {...NOT_TRAINER, isTrainer: true, entry: seg};
	}
	if (seg === 'algorithms') {
		const tail = parts[2] ?? null;
		const reserved = tail === null || ALGORITHMS_SUBS.includes(tail as AlgorithmsSub) || LEGACY_ALGORITHMS_SUBS.has(tail);
		if (!reserved && parts.length === 3) {
			const slug = safeDecode(tail)?.toLowerCase();
			if (slug && CATEGORY_SLUG.test(slug)) {
				return {...NOT_TRAINER, isTrainer: true, entry: 'algorithms', categorySlug: slug};
			}
		}
		return {...NOT_TRAINER, isTrainer: true, entry: 'algorithms', sub: tail};
	}
	if (seg === 'sets') {
		const set = parseSetPath(pathname);
		if (set) {
			return {...NOT_TRAINER, isTrainer: true, entry: 'sets', setCode: set.code, sub: set.add ? 'add' : null};
		}
		// `/trainer/sets` alone is My Sets; a malformed tail has no view and the caller redirects.
		return {...NOT_TRAINER, isTrainer: true, entry: 'sets', sub: parts[3] ?? null};
	}
	if (LEGACY_STUDY_ENTRIES.includes(seg as StudyMode)) {
		return {...NOT_TRAINER, isTrainer: true, entry: 'algorithms', legacyMode: seg as StudyMode, sub: parts[2] ?? null};
	}
	if (isDrillMode(seg)) {
		// One screen each: a longer address is not theirs.
		if (parts.length > 2) return {...NOT_TRAINER, isTrainer: true, unknownMode: true};
		return {...NOT_TRAINER, isTrainer: true, entry: seg, mode: seg};
	}
	if (MODE_ENTRIES.includes(seg as TrainerMode)) {
		return {...NOT_TRAINER, isTrainer: true, entry: seg as TrainerEntry, mode: seg as TrainerMode, sub: parts[2] ?? null};
	}
	return {...NOT_TRAINER, isTrainer: true, unknownMode: true}; // /trainer/foo
}

/**
 * The view a parsed path shows: the menu, the Algorithm Trainer and the set
 * pages. Null when the path belongs to another trainer or its sub-view is unknown
 * (`/trainer/algorithms/foo`, `/trainer/sets/abc/edit`): the caller redirects. The old
 * `/trainer/algorithms/sets` and `/community` tabs are null too; legacyAlgorithmsTarget rewrites
 * them first.
 */
export function trainerViewForPath(parsed: ParsedTrainerPath): TrainerView | null {
	if (!parsed.isTrainer || parsed.unknownMode) return null;
	if (parsed.entry === null) return 'landing';
	if (parsed.entry === 'modes') return 'modes';
	if (parsed.entry === 'community') return 'community';
	if (parsed.entry === 'algorithms') {
		if (parsed.categorySlug) return 'selection';
		if (parsed.sub === null) return 'catalog';
		if (parsed.sub === 'train') return 'training';
		return null;
	}
	if (parsed.entry === 'sets') {
		if (!parsed.setCode) return parsed.sub === null ? 'sets' : null;
		if (parsed.sub === null) return 'set';
		if (parsed.sub === 'add') return 'set-add';
	}
	return null;
}

export interface TrainerSearch {
	/** category slug (`?cat=`) */
	cat: string | null;
	/** set share code (`?set=`) */
	set: string | null;
	/** study mode (`?mode=`) */
	mode: StudyMode | null;
}

export function parseTrainerSearch(search: string | null | undefined): TrainerSearch {
	const p = new URLSearchParams(search || '');
	const mode = p.get('mode');
	return {
		cat: p.get('cat') || null,
		set: p.get('set') || null,
		mode: mode === 'smart' || mode === 'standard' ? mode : null,
	};
}

/**
 * Algorithm Trainer address. Without `sub`, `cat` is the category page (`/trainer/algorithms/pll`)
 * and no `cat` the catalog. In training `set` wins over `cat` (a set study has no selector
 * category). Only Smart is written to the URL; Standard is the default and keeps links short.
 */
export function buildAlgorithmsPath(
	sub: AlgorithmsSub | null,
	query: {cat?: string | null; set?: string | null; mode?: StudyMode | null} = {}
): string {
	const train = !!sub && ALGORITHMS_SUBS.includes(sub);
	let path = train ? `${ALGORITHMS_BASE}/${sub}` : ALGORITHMS_BASE;
	const parts: string[] = [];
	if (!train) {
		if (query.cat) path += '/' + encodeURIComponent(query.cat);
	} else if (query.set) parts.push('set=' + encodeURIComponent(query.set));
	else if (query.cat) parts.push('cat=' + encodeURIComponent(query.cat));
	if (query.mode === 'smart') parts.push('mode=smart');
	return parts.length ? `${path}?${parts.join('&')}` : path;
}

/**
 * `target` with the current address's `?lang=` carried over. A translated page (`?lang=de`) is
 * its own canonical URL; dropping the parameter while the page loads reads to Google as a
 * redirect to the English page, and the translation is never indexed.
 */
export function keepLanguageParam(target: string, currentSearch: string | null | undefined): string {
	const lang = new URLSearchParams(currentSearch || '').get(LANGUAGE_QUERY_PARAM);
	if (!lang) return target;
	const [path, qs = ''] = target.split('?');
	const params = new URLSearchParams(qs);
	if (params.has(LANGUAGE_QUERY_PARAM)) return target;
	params.set(LANGUAGE_QUERY_PARAM, lang);
	return `${path}?${params.toString()}`;
}

/**
 * `/trainer/sets/<name>-<code>` or its picker `.../add`. Pass the set itself so the link carries
 * its name; `{code}` alone (name unknown) gives the bare code, which the set page rewrites once
 * the set has loaded.
 */
export function buildSetPath(set: SetPathRef, add = false): string {
	const base = `${SETS_BASE}/${encodeURIComponent(setPathSegment(set))}`;
	return add ? `${base}/add` : base;
}

/**
 * New address for a legacy path, keeping its query: `/trainer/standard*` or `/trainer/smart*`
 * (a `mode` already in the query wins over the one the old path meant), the old
 * `/trainer/algorithms/sets` and `/trainer/algorithms/community` tabs, and the old selector
 * address `/trainer/algorithms?cat=<slug>`, whose category moved into the path. In training
 * `?cat` stays a query.
 */
export function legacyAlgorithmsTarget(parsed: ParsedTrainerPath, search: string): string | null {
	if (parsed.entry !== 'algorithms') return null;
	const movedTab = !parsed.legacyMode && parsed.sub ? LEGACY_ALGORITHMS_SUBS.get(parsed.sub) : undefined;
	if (movedTab) {
		const qs = (search || '').replace(/^\?/, '');
		return qs ? `${movedTab}?${qs}` : movedTab;
	}
	const params = new URLSearchParams(search || '');
	const oldCat = parsed.sub === null && !parsed.categorySlug ? params.get('cat') : null;
	if (!parsed.legacyMode && !oldCat) return null;
	if (!params.get('mode') && parsed.legacyMode === 'smart') params.set('mode', 'smart');
	let path = ALGORITHMS_BASE;
	if (parsed.sub === 'train') {
		path = `${ALGORITHMS_BASE}/train`;
	} else if (oldCat) {
		params.delete('cat');
		path = `${ALGORITHMS_BASE}/${encodeURIComponent(oldCat.toLowerCase())}`;
	}
	const qs = params.toString();
	return qs ? `${path}?${qs}` : path;
}

/**
 * mode + sub to a pathname. For recognition and efficiency the mode is the path segment;
 * standard and smart map to the Algorithm Trainer (the study mode is a query, see above).
 */
export function buildTrainerPath(mode: TrainerMode | null, sub?: string | null): string {
	if (!mode) return '/trainer';
	if (mode === 'standard' || mode === 'smart') {
		return sub === 'train' ? `${ALGORITHMS_BASE}/train` : ALGORITHMS_BASE;
	}
	return sub ? `/trainer/${mode}/${sub}` : `/trainer/${mode}`;
}

// ──────────────────── Recognition sub ↔ view ────────────────────
// URL segment 'train' ↔ recognition view 'trainer' (isim farki); null ↔ 'home'.

const RECOGNITION_SUB_TO_VIEW: Record<string, RecognitionView> = {
	setup: 'setup',
	train: 'trainer',
	results: 'results',
	settings: 'settings',
	history: 'history',
	glossary: 'glossary',
};

const RECOGNITION_VIEW_TO_SUB: Record<RecognitionView, string | null> = {
	home: null,
	setup: 'setup',
	trainer: 'train',
	results: 'results',
	settings: 'settings',
	history: 'history',
	glossary: 'glossary',
};

/** URL sub segmenti → recognition view. Bilinmeyen sub null doner (guard redirect). */
export function recognitionSubToView(sub: string | null): RecognitionView | null {
	if (sub === null) return 'home';
	return RECOGNITION_SUB_TO_VIEW[sub] ?? null;
}

export function recognitionViewToSub(view: RecognitionView): string | null {
	return RECOGNITION_VIEW_TO_SUB[view] ?? null;
}

// ──────────────────── Efficiency sub ↔ view ────────────────────
// null ↔ 'trainer'; 'settings' ↔ 'settings'.

/** URL sub segmenti → efficiency view. Bilinmeyen sub null doner (guard redirect). */
export function efficiencySubToView(sub: string | null): EfficiencyView | null {
	if (sub === null) return 'trainer';
	if (sub === 'settings') return 'settings';
	return null;
}

export function efficiencyViewToSub(view: EfficiencyView): string | null {
	return view === 'settings' ? 'settings' : null;
}

// ──────────────────── Efficiency config query (Faz 4) ────────────────────
// `?type=cross|xcross|eocross&rot=<orientation>&axis=LR|FB&len=<n>&slot=<0-3>`
// axis sadece eocross'ta, slot sadece xcross'ta anlamli. Reducer normalize eder.

export interface EfficiencyConfigQuery {
	type: string | null;
	rot: string | null;
	axis: string | null;
	len: number | null;
	slot: number | null;
}

export function parseEfficiencyQuery(search: string): EfficiencyConfigQuery {
	const p = new URLSearchParams(search);
	const lenRaw = p.get('len');
	const slotRaw = p.get('slot');
	const num = (v: string | null): number | null =>
		v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
	return {type: p.get('type'), rot: p.get('rot'), axis: p.get('axis'), len: num(lenRaw), slot: num(slotRaw)};
}

export function buildEfficiencySearch(
	type: string,
	rotation: string,
	eoAxis: string,
	targetLength?: number,
	xcrossSlot?: number,
): string {
	const parts: string[] = ['type=' + type];
	if (rotation) parts.push('rot=' + encodeURIComponent(rotation));
	if (type === 'eocross') parts.push('axis=' + eoAxis);
	if (targetLength !== undefined) parts.push('len=' + targetLength);
	if (type === 'xcross' && xcrossSlot !== undefined) parts.push('slot=' + xcrossSlot);
	return '?' + parts.join('&');
}
