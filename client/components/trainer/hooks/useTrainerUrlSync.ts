/**
 * useTrainerUrlSync: two-way sync between TrainerContext and the URL for the Algorithm Trainer
 * (trainer-sets 2.5, 6.1).
 *
 * URL scope:
 *   /trainer                       hub (two cards)
 *   /trainer/modes                 the Trainers page
 *   /trainer/algorithms            category list, `?mode=smart`
 *   /trainer/algorithms/<slug>     one category's page, `?mode=smart`
 *   /trainer/algorithms/train      training, `?cat=<slug>` or `?set=<code>`, `&mode=smart`
 *   /trainer/sets                  My Sets
 *   /trainer/community             Community Sets (its own query belongs to that page)
 *   /trainer/sets/:code[/add]      set page / its picker (the URL owns these, state follows)
 *   legacy /trainer/standard*, /trainer/smart*, /trainer/algorithms/{sets,community} and
 *   /trainer/algorithms?cat=<slug>: rewritten to the new address, query kept.
 * Subset and algorithm checks stay out of the URL (a ZBLL selection would make it huge); a set
 * study is fully described by `?set=`.
 *
 * Study mode: `?mode=` asks for one, else the current mode, else the remembered `lastMode`.
 * Smart falls back to Standard quietly for a Basic user (a shared link never opens the Pro
 * screen); the cube tracking lock itself stays in TrainingArea.
 *
 * Cold `?set=` open: the set is loaded (device cache first, then network, see
 * lib/alg_sets/types.ts loadSetForStudy) and START_SET_STUDY starts the session with the rows
 * picked on the set page in this tab (lib/alg_sets/selection.ts), or the whole set. A set that
 * cannot be opened sends the user to its page, which says why.
 *
 * OWNERSHIP: while the mode is recognition / efficiency / ollcp this hook writes no URL (their
 * own hooks do); it still reads the entry segment. Anti-echo: idempotent diffs, and the address
 * wins when both sides change at once (useUrlLeads).
 */
import {useEffect, useRef} from 'react';
import {useHistory, useLocation} from 'react-router-dom';
import {useTrainerContext} from '../TrainerContext';
import {useAlgorithmData, getBestTime} from './useAlgorithmData';
import {
	ALGORITHMS_BASE,
	COMMUNITY_PATH,
	HUB_PATH,
	MODES_PATH,
	MY_SETS_PATH,
	buildAlgorithmsPath,
	buildSetPath,
	keepLanguageParam,
	legacyAlgorithmsTarget,
	parseTrainerPath,
	parseTrainerSearch,
	trainerViewForPath,
} from '../../../util/trainer/url/trainer_url';
import {categoryToSlug, slugToCategory} from '../../../util/trainer/url/category_slug';
import {resolveStudyMode, smartModeAllowed} from '../../../util/trainer/study_mode';
import {canStudyWithSmartCube, startSetStudyPayload} from '../../../util/trainer/set_queue';
import {loadSetForStudy} from '../../../lib/alg_sets/types';
import {readSetSelection} from '../../../lib/alg_sets/selection';
import {useMe} from '../../../util/hooks/useMe';
import {isPro, isProEnabled} from '../../../lib/pro';
import {useUrlLeads} from './useUrlLeads';
import type {StudyMode, TrainerAction, TrainerSessionState} from '../types';

function isStudyModeState(mode: TrainerSessionState['mode']): mode is StudyMode {
	return mode === 'standard' || mode === 'smart';
}

export function useTrainerUrlSync() {
	const {state, dispatch} = useTrainerContext();
	const {categories} = useAlgorithmData();
	const history = useHistory();
	const location = useLocation();
	const me = useMe();
	const smartAllowed = smartModeAllowed(isProEnabled(), isPro(me || undefined));

	const stateRef = useRef(state);
	stateRef.current = state;
	const locRef = useRef(location);
	locRef.current = location;
	const catsRef = useRef(categories);
	catsRef.current = categories;
	const reducerMountRef = useRef(false);
	const urlLeads = useUrlLeads();
	/** Code of the set whose load is in flight (one at a time; a newer one supersedes it). */
	const loadingSetRef = useRef<string | null>(null);
	const unmountedRef = useRef(false);

	useEffect(() => {
		unmountedRef.current = false;
		return () => {
			unmountedRef.current = true;
		};
	}, []);

	// ── URL → reducer ────────────────────────────────────────────────
	useEffect(() => {
		const s = stateRef.current;
		const follow = (action: TrainerAction) => {
			urlLeads.current = true;
			dispatch(action);
		};
		const parsed = parseTrainerPath(location.pathname);

		if (parsed.unknownMode) {
			history.replace('/trainer'); // unknown entry → landing
			return;
		}

		if (!parsed.entry) {
			if (s.view !== 'landing') follow({type: 'SET_VIEW', payload: 'landing'});
			return;
		}

		if (parsed.entry === 'modes') {
			if (s.view !== 'modes') follow({type: 'SET_VIEW', payload: 'modes'});
			return;
		}

		// recognition / efficiency / ollcp: their sub-views belong to their own hooks
		if (parsed.mode) {
			if (s.mode !== parsed.mode) follow({type: 'SET_MODE', payload: parsed.mode});
			return;
		}

		// ── Algorithm Trainer ──
		const legacy = legacyAlgorithmsTarget(parsed, location.search);
		if (legacy) {
			history.replace(legacy);
			return;
		}

		const view = trainerViewForPath(parsed);
		if (!view) {
			history.replace(parsed.entry === 'sets' ? MY_SETS_PATH : ALGORITHMS_BASE);
			return;
		}

		const query = parseTrainerSearch(location.search);

		// ── Study mode ──
		const inAlgorithms = isStudyModeState(s.mode);
		const mode = resolveStudyMode(query.mode, inAlgorithms ? (s.mode as StudyMode) : s.options.lastMode, smartAllowed);
		// The view the reducer is in after this run's dispatches (stateRef is not updated in between).
		let currentView = s.view;
		if (!inAlgorithms) {
			// Entering from the hub or another trainer.
			follow({type: 'SET_MODE', payload: mode});
			currentView = 'catalog';
		} else if (s.mode !== mode) {
			// A link or history entry asked for the other mode: follow it, without changing lastMode.
			follow({type: 'SET_STUDY_MODE', payload: mode, remember: false});
		}

		// ── Category: the path on a category page, `?cat=` in category training ──
		let category: string | null = null;
		const catSlug = view === 'selection' ? parsed.categorySlug : view === 'training' && !query.set ? query.cat : null;
		if (catSlug) {
			const cats = catsRef.current;
			if (cats.length === 0) return; // categories not loaded yet; the categories.length dep re-runs this
			category = slugToCategory(catSlug, cats);
			if (!category) {
				history.replace(buildAlgorithmsPath(null, {mode})); // unresolvable slug → category list
				return;
			}
			// A link to a category a smart cube cannot run, opened in Smart Cube mode.
			if (view === 'selection' && mode === 'smart' && !canStudyWithSmartCube(category)) {
				history.replace(buildAlgorithmsPath(null, {mode}));
				return;
			}
			// ONLY when it really differs (SET_CATEGORY resets subsets and checks)
			if (s.selectedCategory !== category) follow({type: 'SET_CATEGORY', payload: category});
		}

		// ── View ──
		if (view === 'training') {
			if (query.set) {
				const code = query.set;
				if (s.activeSet && s.activeSet.code === code) {
					if (currentView !== 'training') follow({type: 'SET_VIEW', payload: 'training'});
				} else if (loadingSetRef.current !== code) {
					startSetLoad(code);
				}
				return;
			}
			if (s.checkedAlgorithms.length === 0 || s.activeSet) {
				// Cold /train with no selection (checks are not in the URL) → the category page
				// (the category list without a category)
				const cat = category || s.selectedCategory;
				history.replace(buildAlgorithmsPath(null, {cat: cat ? categoryToSlug(cat) : null, mode}));
			} else if (currentView !== 'training') {
				follow({type: 'SET_VIEW', payload: 'training'});
			}
			return;
		}

		if (currentView !== view) follow({type: 'SET_VIEW', payload: view});

		function startSetLoad(code: string) {
			loadingSetRef.current = code;
			if (stateRef.current.pendingSetCode !== code) follow({type: 'SET_PENDING_SET', payload: code});

			const finish = (set: Awaited<ReturnType<typeof loadSetForStudy>>) => {
				if (loadingSetRef.current !== code) return; // superseded by another set
				loadingSetRef.current = null;
				if (unmountedRef.current) return;
				// Still wanted? The user may have left the loading screen.
				const loc = locRef.current;
				const stillHere =
					trainerViewForPath(parseTrainerPath(loc.pathname)) === 'training' &&
					parseTrainerSearch(loc.search).set === code;
				if (!stillHere) return;
				if (!set) {
					dispatch({type: 'SET_PENDING_SET', payload: null});
					history.replace(buildSetPath({code}));
					return;
				}
				// The rows picked on the set page (same tab): a reload keeps studying the pick.
				dispatch({type: 'START_SET_STUDY', payload: startSetStudyPayload(set, getBestTime, readSetSelection(set.id))});
			};

			loadSetForStudy(code).then(finish, () => finish(null));
		}
		// smartAllowed: a login or a Pro purchase while on the page re-evaluates the mode.
	}, [location.pathname, location.search, categories.length, smartAllowed, dispatch, history]);

	// ── reducer → URL ────────────────────────────────────────────────
	useEffect(() => {
		if (!reducerMountRef.current) {
			reducerMountRef.current = true;
			return;
		}
		// The address moved in this commit too: the view is on its way to it, see useUrlLeads.
		if (urlLeads.current) return;
		const s = state;
		if (s.mode === 'recognition' || s.mode === 'efficiency' || s.mode === 'ollcp' || s.mode === 'csp-trace') return;

		const loc = locRef.current;
		const mode: StudyMode | null = isStudyModeState(s.mode) ? s.mode : null;
		const cat = s.selectedCategory ? categoryToSlug(s.selectedCategory) : null;
		let target: string;
		if (s.view === 'modes') {
			target = MODES_PATH;
		} else if (!s.mode || s.view === 'landing') {
			target = HUB_PATH;
		} else {
			switch (s.view) {
				case 'catalog':
					target = buildAlgorithmsPath(null, {mode});
					break;
				case 'selection':
					// A category page without its category is a cold load still waiting for the
					// library: the address already names the category, leave it.
					if (!cat) return;
					target = buildAlgorithmsPath(null, {cat, mode});
					break;
				case 'training': {
					const setCode = s.activeSet?.code || s.pendingSetCode;
					target = setCode
						? buildAlgorithmsPath('train', {set: setCode, mode})
						: buildAlgorithmsPath('train', {cat, mode});
					break;
				}
				case 'sets':
					target = MY_SETS_PATH;
					break;
				case 'community':
					// The community page owns its query (?q, ?sort, ?puzzle).
					target = loc.pathname === COMMUNITY_PATH ? COMMUNITY_PATH + loc.search : COMMUNITY_PATH;
					break;
				default:
					// set / set-add: the URL is the source (the code lives only there).
					return;
			}
		}

		target = keepLanguageParam(target, loc.search);
		const [targetPath] = target.split('?');
		const current = loc.pathname + loc.search;
		if (target !== current) {
			if (targetPath !== loc.pathname) history.push(target);
			else history.replace(target);
		}
	}, [state.mode, state.view, state.selectedCategory, state.activeSet?.code, state.pendingSetCode, history]);
}
