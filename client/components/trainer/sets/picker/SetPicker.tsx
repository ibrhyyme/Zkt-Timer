/**
 * SetPicker: "Add algorithms" for a set, /trainer/sets/:code/add (trainer-sets 5).
 *
 * The categories on the left and the picked one's case table beside them, from $bp-lg; narrower,
 * the categories first and the table a step further (`?group=`, its own history entry, so the back
 * gesture returns to the categories before it leaves the picker). The selection survives the
 * steps, so cases from OLL, PLL and 2x2 CLL go in with one "Add to set".
 *
 * Each case carries a variant (5.4): by default the algorithm the user already runs for it on
 * this device, else the library one; the open case offers the others of the library and the shared
 * pool. The server only accepts library and pool texts: a refused default variant falls back to the
 * library algorithm once (5.5) instead of losing the selection.
 *
 * Owner only: anybody else is sent to the set page.
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {Prompt, useHistory, useLocation} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {CircleNotch, WifiSlash} from 'phosphor-react';
import block from '../../../../styles/bem';
import Button from '../../../common/button/Button';
import PageTitle from '../../../common/page_title/PageTitle';
import {fetchDefaultAlgs, readSavedAlgorithmTexts} from '../../hooks/useAlgorithmData';
import {useMe} from '../../../../util/hooks/useMe';
import {useOnlineStatus} from '../../../../util/hooks/useOnlineStatus';
import {useKeyboardInset} from '../../../../util/hooks/useKeyboardInset';
import {useTrainerDb} from '../../../../util/hooks/useTrainerDb';
import {hapticImpact} from '../../../../util/native-plugins';
import {toastError, toastInfo, toastSuccess} from '../../../../util/toast';
import {getGqlErrorMessage} from '../../../../util/gql-error';
import {buildSetPath, MY_SETS_PATH, parseSetPath} from '../../../../util/trainer/url/trainer_url';
import {buildCaseIndex, CASE_SEARCH_LIMIT, searchCases} from '../../../../util/trainer/case_search';
import {categoryDisplayName, categoryInfoKey, categoryLongName} from '../../../../util/trainer/catalog';
import {trainerAlgText} from '../../../../util/trainer/set_queue';
import {algSetCaseKey} from '../../../../../shared/trainer/alg_sets';
import {loadAlgSet, peekCachedAlgSet, rememberAlgSet} from '../../../../lib/alg_sets/loader';
import {upsertOwnSet} from '../../../../lib/alg_sets/store';
import CaseThumb from '../../menu/CaseThumb';
import {useBreakpoint} from '../../recognition/hooks/useBreakpoint';
import TrainerToolbar from '../../toolbar/TrainerToolbar';
import {addItemsWithFallback} from '../add_items';
import {SearchBox} from '../parts';
import PickerCases from './PickerCases';
import {SelectionBar, SelectionPanel} from './SelectionBar';
import {
	addedItemIds,
	buildPickerSearch,
	buildPickerTree,
	countByCategory,
	defaultVariant,
	findPickerCategory,
	parsePickerGroup,
	remainingSlots,
	type AddItemInput,
	type PickerCase,
	type PickerCategory,
	type PickerSelectionItem,
} from './picker_model';
import type {AlgorithmSubset} from '../../types';
import type {AlgSetData} from '../../../../lib/alg_sets/types';
import '../../menu/TrainerMenu.scss';
import '../../panels/algorithm_selector/CasePage.scss';
import '../AlgSets.scss';

const b = block('alg-sets');
const frame = block('trainer-cases');
const card = block('trainer-menu');

/** $bp-lg: the categories stand beside the table. */
const WIDE = '(min-width: 1024px)';

type LoadStatus = 'loading' | 'ready' | 'not_found' | 'offline' | 'error';

interface PickerHistoryState {
	/** Categories opened above the picker's first entry (the back gesture closes them). */
	pickerDepth?: number;
}

export default function SetPicker() {
	const {t} = useTranslation();
	const history = useHistory();
	const location = useLocation<PickerHistoryState | undefined>();
	const me = useMe();
	const online = useOnlineStatus();
	const keyboardInset = useKeyboardInset();
	const dbVersion = useTrainerDb();
	const wide = useBreakpoint(WIDE);

	const code = parseSetPath(location.pathname)?.code || '';

	// ── Set ─────────────────────────────────────────────────────────────
	const [set, setSet] = useState<AlgSetData | null>(() => peekCachedAlgSet(code));
	const [status, setStatus] = useState<LoadStatus>(() => (peekCachedAlgSet(code) ? 'ready' : 'loading'));
	const [reloadKey, setReloadKey] = useState(0);
	const ownCodeChange = useRef<string | null>(null);

	useEffect(() => {
		if (!code) return;
		if (ownCodeChange.current === code) {
			ownCodeChange.current = null;
			return;
		}
		let alive = true;
		const cached = peekCachedAlgSet(code);
		setSet(cached);
		setStatus(cached ? 'ready' : 'loading');
		loadAlgSet(code).then(({loaded, notFound}) => {
			if (!alive) return;
			if (loaded) {
				if (!loaded.set.is_owner) {
					history.replace(buildSetPath({code: loaded.set.code || code, name: loaded.set.name}));
					return;
				}
				if (loaded.set.code && loaded.set.code !== code) {
					ownCodeChange.current = loaded.set.code;
					history.replace(buildSetPath(loaded.set, true) + (typeof window !== 'undefined' ? window.location.search : ''));
				}
				setSet(loaded.set);
				setStatus('ready');
				return;
			}
			if (cached && !notFound) return; // keep the device copy
			setSet(null);
			setStatus(notFound ? 'not_found' : typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error');
		});
		return () => {
			alive = false;
		};
	}, [code, me?.id, reloadKey, history]);

	// A cached copy of somebody else's set (saved) is not ours to edit either.
	useEffect(() => {
		if (set && !set.is_owner) history.replace(buildSetPath({code: set.code || code, name: set.name}));
	}, [set, code, history]);

	// ── Library ─────────────────────────────────────────────────────────
	const [library, setLibrary] = useState<Record<string, AlgorithmSubset[]> | null>(null);
	const [libraryError, setLibraryError] = useState(false);
	useEffect(() => {
		let alive = true;
		fetchDefaultAlgs().then(
			(data) => alive && setLibrary(data),
			() => alive && setLibraryError(true)
		);
		return () => {
			alive = false;
		};
	}, []);

	// The algorithm the user runs per case on this device (re-read when the trainer data changes).
	const deviceTexts = useMemo(() => readSavedAlgorithmTexts(), [dbVersion]);

	const tree = useMemo(() => buildPickerTree(library), [library]);
	const categoryOrder = useMemo(() => tree.flatMap((p) => p.categories.map((c) => c.category)), [tree]);
	const index = useMemo(() => buildCaseIndex(library, t, categoryOrder), [library, t, categoryOrder]);
	const caseByKey = useMemo(() => {
		const map = new Map<string, PickerCase>();
		for (const puzzle of tree) for (const cat of puzzle.categories) for (const c of cat.cases) map.set(c.key, c);
		return map;
	}, [tree]);

	// ── Selection ───────────────────────────────────────────────────────
	const [selection, setSelection] = useState<Map<string, PickerSelectionItem>>(() => new Map());
	const [limitHit, setLimitHit] = useState(false);
	const [panelOpen, setPanelOpen] = useState(false);
	const [adding, setAdding] = useState(false);
	const leavingRef = useRef(false);

	const inSet = useMemo(() => new Set((set?.items || []).map((row) => algSetCaseKey(row.category, row.case_name))), [set]);
	const setItemCount = set ? Math.max(set.items.length, set.item_count) : 0;
	const inSetByCategory = useMemo(() => countByCategory(set?.items || []), [set]);
	const selectedByCategory = useMemo(() => countByCategory(selection.values()), [selection]);
	const selectedItems = useMemo(() => Array.from(selection.values()), [selection]);

	const variantOf = useCallback(
		(pc: PickerCase) => selection.get(pc.key)?.algorithm || defaultVariant(pc.libraryAlg, deviceTexts.get(pc.key)),
		[selection, deviceTexts]
	);

	// The latest selection for handlers and sheets (a fast second tap, or a sheet opened earlier).
	const selectionRef = useRef(selection);
	selectionRef.current = selection;
	const commit = useCallback((next: Map<string, PickerSelectionItem>) => {
		selectionRef.current = next;
		setSelection(next);
		hapticImpact('light');
	}, []);

	/** Selects the cases with the algorithms they go in with, or takes them out. */
	const select = useCallback(
		(keys: string[], on: boolean, algorithm?: string) => {
			const next = new Map(selectionRef.current);
			let full = false;
			for (const key of keys) {
				if (!on) {
					next.delete(key);
					continue;
				}
				if (!next.has(key) && !remainingSlots(setItemCount, next.size)) {
					full = true;
					break;
				}
				const {category, subset, name, libraryAlg} = caseByKey.get(key)!;
				next.set(key, {
					key,
					category,
					case_name: name,
					subset,
					algorithm: algorithm || next.get(key)?.algorithm || defaultVariant(libraryAlg, deviceTexts.get(key)),
				});
			}
			setLimitHit(full);
			commit(next);
			return !full;
		},
		[setItemCount, caseByKey, deviceTexts, commit]
	);

	useEffect(() => {
		if (selection.size === 0) setPanelOpen(false);
	}, [selection.size]);

	// ── Categories ──────────────────────────────────────────────────────
	const depth = location.state?.pickerDepth || 0;
	const picked = findPickerCategory(tree, parsePickerGroup(location.search));
	// A wide screen always shows a category: the first one when the address names none.
	const category: PickerCategory | null = picked || (wide ? tree[0]?.categories[0] : null) || null;

	const [query, setQuery] = useState('');
	const searching = query.trim().length > 0;
	const search = useMemo(() => (searching ? searchCases(index, query) : null), [searching, index, query]);
	const found = useMemo(() => search?.results.map((result) => caseByKey.get(result.key)!) ?? [], [search, caseByKey]);

	const openCategory = (name: string | null) => {
		setQuery('');
		const target = {pathname: location.pathname, search: buildPickerSearch(name)};
		if (wide || !name) history.replace({...target, state: {pickerDepth: depth}});
		else history.push({...target, state: {pickerDepth: depth + 1}});
	};
	const stepBack = () => {
		if (depth > 0) history.goBack();
		else openCategory(null);
	};

	const scrollRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (scrollRef.current) scrollRef.current.scrollTop = 0;
	}, [category?.category, searching]);

	// ── Add ─────────────────────────────────────────────────────────────
	const libraryAlgOf = useCallback((key: string) => caseByKey.get(key)?.libraryAlg || null, [caseByKey]);

	const finish = useCallback(
		(next: AlgSetData, before: string[], fallbackCount: number) => {
			const full: AlgSetData = {...next, is_owner: true};
			rememberAlgSet(full);
			upsertOwnSet(full);
			const addedIds = addedItemIds(before, full.items);
			leavingRef.current = true;
			const target = buildSetPath({code: full.code || code, name: full.name});
			const navState = {addedIds};
			if (depth > 0) {
				// Drop the picker's own steps from the history first, then swap the picker for the set page.
				const unlisten = history.listen(() => {
					unlisten();
					history.replace(target, navState);
				});
				history.go(-depth);
			} else {
				history.replace(target, navState);
			}
			if (fallbackCount > 0) toastInfo(t('trainer.sets.variant_fallback', {count: fallbackCount}));
			else toastSuccess(t('trainer.sets.picker.added', {count: addedIds.length || selectedItems.length}));
		},
		[code, depth, history, t, selectedItems.length]
	);

	const submit = useCallback(async () => {
		if (!set || adding || selection.size === 0 || !online) return;
		setAdding(true);
		const before = Array.from(inSet);
		const items: AddItemInput[] = selectedItems.map((s) => ({category: s.category, case_name: s.case_name, algorithm: s.algorithm}));
		try {
			// Refused default variants fall back to the library algorithm once (shared with "Add to set", T12).
			const {set: next, fallbackCount} = await addItemsWithFallback(set.id, items, libraryAlgOf);
			finish(next, before, fallbackCount);
		} catch (err) {
			setAdding(false);
			toastError(getGqlErrorMessage(err, t, 'trainer.sets.load_error'));
		}
	}, [set, adding, selection.size, online, inSet, selectedItems, libraryAlgOf, finish, t]);

	// Leaving with picked but not added cases asks first (5.5). Steps inside the picker do not.
	const promptMessage = useCallback(
		(next: {pathname: string}) => {
			if (leavingRef.current || next.pathname === location.pathname) return true;
			return t('trainer.sets.leave_unsaved');
		},
		[location.pathname, t]
	);

	// ── Render ──────────────────────────────────────────────────────────
	const ready = status === 'ready' && !!set && !!library;
	// A narrow screen's second step: the back arrow returns to the categories.
	const inCategory = !wide && !!picked;

	let state: ReactNode = null;
	if (!ready) {
		const failed = libraryError || (status !== 'loading' && status !== 'ready');
		state = failed ? (
			<div className={b('empty')}>
				{status === 'offline' ? <WifiSlash size={28} aria-hidden="true" /> : null}
				<p>
					{status === 'not_found'
						? t('alg_set_errors.not_found')
						: status === 'offline'
							? t('trainer.sets.offline_needed')
							: t('trainer.sets.load_error')}
				</p>
				{status === 'not_found' ? (
					<Button gray text={t('trainer.sets.my_sets')} to={MY_SETS_PATH} />
				) : (
					<Button
						gray
						text={t('trainer.sets.retry')}
						onClick={() => {
							setLibraryError(false);
							if (!library) fetchDefaultAlgs().then(setLibrary, () => setLibraryError(true));
							setReloadKey((k) => k + 1);
						}}
					/>
				)}
			</div>
		) : (
			<p className={b('status')}>
				<CircleNotch className="spin" size={18} aria-hidden="true" /> {t('trainer.sets.loading')}
			</p>
		);
	}

	const searchBox = (
		<SearchBox
			value={query}
			maxLength={60}
			placeholder={t('trainer.sets.picker.search_placeholder')}
			onChange={setQuery}
			onClear={() => setQuery('')}
		/>
	);

	const table = (cases: PickerCase[], name: string | null) => (
		<PickerCases
			key={name ?? 'search'}
			cases={cases}
			found={!name}
			variantOf={variantOf}
			inSet={inSet}
			selection={selection}
			onSelect={select}
			scrollRef={scrollRef}
		/>
	);
	const results = !search ? null : found.length ? (
		<>
			{table(found, null)}
			{search.total > CASE_SEARCH_LIMIT ? (
				<p className={frame('empty')}>{t('trainer.sets.picker.more_results', {count: CASE_SEARCH_LIMIT})}</p>
			) : null}
		</>
	) : (
		<p className={frame('empty')}>{t('trainer.sets.picker.no_results')}</p>
	);

	/** "9 in set", "2 selected" beside a category. */
	const counts = (name: string) => {
		const already = inSetByCategory.get(name);
		const chosen = selectedByCategory.get(name);
		return (
			<>
				{already ? <span className={b('in-set')}>{t('trainer.sets.picker.in_set_count', {count: already})}</span> : null}
				{chosen ? <span className={b('chosen')}>{t('trainer.sets.selected_count', {count: chosen})}</span> : null}
			</>
		);
	};

	const categoryCards = tree.map(({cubeType, categories}) => (
		<section key={cubeType}>
			<h2 className={b('section-title')}>{cubeType}</h2>
			<div className={b('grid')}>
				{categories.map(({category: name, cases}) => (
					<button key={name} type="button" className={card('category')} onClick={() => openCategory(name)}>
						<CaseThumb
							info={{category: name, algorithm: trainerAlgText(cases[0].libraryAlg)}}
							className={card('category-pic')}
						/>
						<span className={card('category-body')}>
							<span className={card('category-name')}>{categoryDisplayName(name)}</span>
							<span className={card('category-long')}>
								{categoryLongName(name, t(`trainer.cat_info.${categoryInfoKey(name)}.title`, {defaultValue: ''}))}
							</span>
							<span className={b('meta')}>
								<span>{t('trainer.sets.picker.case_count', {count: cases.length})}</span>
								{counts(name)}
							</span>
						</span>
					</button>
				))}
			</div>
		</section>
	));

	const categoryList = (
		<nav className={b('nav')} aria-label={t('trainer.category')}>
			{searchBox}
			{tree.map(({cubeType, categories}) => (
				<section key={cubeType}>
					<h2 className={b('nav-title')}>{cubeType}</h2>
					{categories.map(({category: name, cases}) => {
						const active = !searching && category?.category === name;
						return (
							<button
								key={name}
								type="button"
								className={b('nav-item', {active})}
								aria-current={active ? 'true' : undefined}
								onClick={() => openCategory(name)}
							>
								<span className={b('nav-name')}>{categoryDisplayName(name)}</span>
								{counts(name)}
								<span className={b('nav-total')}>{cases.length}</span>
							</button>
						);
					})}
				</section>
			))}
		</nav>
	);

	return (
		<>
			<PageTitle pageName={inCategory ? picked!.category : t('trainer.sets.add_algorithms')} />
			{/* The keyboard covers the bottom of the page on iOS: lift the bar above it. */}
			<div className={frame()} style={{paddingBottom: keyboardInset}}>
				<Prompt when={selection.size > 0} message={promptMessage} />
				<TrainerToolbar onStepBack={inCategory ? stepBack : undefined} />
				{wide && ready ? (
					<div className={b('two')}>
						{categoryList}
						<div ref={scrollRef} className={b('two-cases')}>
							{results ?? table(category!.cases, category!.category)}
						</div>
					</div>
				) : (
					<div ref={scrollRef} className={frame('scroll')}>
						<div className={`${frame('page')} ${b('add')}`}>
							{state ??
								(inCategory ? (
									table(picked!.cases, picked!.category)
								) : (
									<>
										{searchBox}
										{results ?? categoryCards}
									</>
								))}
						</div>
					</div>
				)}

				{panelOpen && selectedItems.length > 0 ? (
					<SelectionPanel items={selectedItems} onRemove={(key) => select([key], false)} />
				) : null}
				{ready ? (
					<SelectionBar
						count={selectedItems.length}
						panelOpen={panelOpen}
						onTogglePanel={() => setPanelOpen((open) => !open)}
						onClear={() => select([...selection.keys()], false)}
						onAdd={submit}
						adding={adding}
						online={online}
						limitHit={limitHit}
					/>
				) : null}
			</div>
		</>
	);
}
