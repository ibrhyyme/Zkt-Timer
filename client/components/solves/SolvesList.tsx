import React, { ReactNode, useEffect, useMemo, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import './Solves.scss';
import CubePicker from '../common/cube_picker/CubePicker';
import SubsetPicker from '../timer/header_control/SubsetPicker';
import BucketPicker from '../timer/header_control/BucketPicker';
import Empty from '../common/empty/Empty';
import { SortAscending, SortDescending, Share, Funnel, ListChecks, Trash, X, CheckSquare, BookmarkSimple, Timer } from 'phosphor-react';
import SolveListRow from './solve_row/SolveListRow';
import Loading from '../common/loading/Loading';
import { formatInteger } from '../../util/locale_format';
import { fetchAllCubeTypesSolved, fetchSolveCount, fetchSolves, FilterSolvesOptions, fetchSolve } from '../../db/solves/query'; // Added fetchSolve
import { getUniqueCubeTypes, getSubsetsForBuckets } from '../../util/cubes/util';
import { useSolveDb } from '../../util/hooks/useSolveDb';
import jsonStr from 'json-stable-stringify';
import { toStoredSubset } from '../../../shared/solve';
import Button, { CommonType } from '../common/button/Button';
import Dropdown from '../common/inputs/dropdown/Dropdown';
import { IDropdownOption } from '../common/inputs/dropdown/dropdown_option/DropdownOption';
import block from '../../styles/bem';
import { openModal } from '../../actions/general';
import HistoryModal from '../modules/history/history_modal/HistoryModal';
import { useDispatch } from 'react-redux';
import { useMe } from '../../util/hooks/useMe';
import { useGeneral } from '../../util/hooks/useGeneral';
import PageTitle from '../common/page_title/PageTitle';
import { LokiFetchOptions } from '../../db/lokijs';
import { Solve } from '../../../server/schemas/Solve.schema';
import ResultCount from '../common/result_count/ResultCount';
import { deleteMultipleSolvesDb } from '../../db/solves/update'; // Import delete logic
import { convertTimeStringToSeconds } from '../../util/time';
import { useLocation } from 'react-router-dom';
import { puzzleOfBucket } from '../../../shared/cube_puzzle';
import { canReadSync } from '../../lib/sync-gate';
import CubeFilterPicker from './cube_filter/CubeFilterPicker';
import { useSavedSolves } from '../../lib/saved_solves/store';
import { useCubeFilter } from './cube_filter/useCubeFilter';
import { cubeFitsPuzzle } from './cube_filter/cube_filter_options';


const PAGE_SIZE = 25;
const ALL_CUBES_MARKER = '__all_cubes__';
// Opening link of the Cube filter (cube profile: "Bu küpün çözümleri"). Read once on mount;
// after that the choice lives in this page's state, as every other filter here does.
const CUBE_QUERY_PARAM = 'cube';

const b = block('solves-list');

export default function SolvesList() {
	const { t, i18n } = useTranslation();
	const dispatch = useDispatch();
	const me = useMe();
	const mobileMode = useGeneral('mobile_mode');

	const [cubeType, setCubeType] = useState<string>(ALL_CUBES_MARKER);
	const [scrambleSubset, setScrambleSubset] = useState<string | null>(null);
	const [page, setPage] = useState(0);
	const [moreResults, setMoreResults] = useState(true);
	const [totalResults, setTotalResults] = useState(0);
	const [sortBy, setSortBy] = useState<keyof Solve>('started_at');
	const [sortInverse, setSortInverse] = useState(false);
	const [solves, setSolves] = useState<Solve[]>([]);
	const [filters, setFilters] = useState<FilterSolvesOptions>({});
	const updateCount = useSolveDb();
	const { saved: savedIds } = useSavedSolves();
	const [savedOnly, setSavedOnly] = useState(false);

	// useLocation, not window.location: same value on the server and in the first client frame
	const { search } = useLocation();
	const [cubeFilterId, setCubeFilterId] = useState<string | null>(() => new URLSearchParams(search).get(CUBE_QUERY_PARAM));
	const isAllCubes = cubeType === ALL_CUBES_MARKER;
	const cubeFilter = useCubeFilter({
		requestedId: cubeFilterId,
		puzzle: isAllCubes ? null : puzzleOfBucket(cubeType, toStoredSubset(scrambleSubset)),
		allMode: isAllCubes,
	});
	const selectedCubeId = cubeFilter.cube?.id ?? null;

	// Selection State
	const [isSelectionMode, setIsSelectionMode] = useState(false);
	const [selectedSolves, setSelectedSolves] = useState<Set<string>>(new Set());
	const [isDeleting, setIsDeleting] = useState(false);

	// Time Filter State
	const [showTimeFilter, setShowTimeFilter] = useState(false);
	const [minTime, setMinTime] = useState('');
	const [maxTime, setMaxTime] = useState('');
	const timeFilterRef = useRef<HTMLDivElement>(null);

	// Was a hard-coded English string with an English plural rule, shown as-is in
	// all five languages. i18next picks the plural form per locale.
	const baseSolveCountText = t('solves_page.solve_count', {
		count: totalResults,
		// Grouped in the app's language: "12.450" in Turkish, not the US "12,450" (2.7-d)
		countText: formatInteger(totalResults, i18n.language),
	});
	// Basic users keep their history on the device, so a cube's count here can differ from its
	// profile's server count; same wording as the profile (magnet-cubes 8.1).
	const solveCountText = selectedCubeId && !canReadSync()
		? `${baseSolveCountText} (${t('cubes.profile_local_note')})`
		: baseSolveCountText;

	useEffect(() => {
		const list = fetchSolvesWithFilter();
		const results = fetchSolveCount(getFinalFilter());
		const moreResults = page * PAGE_SIZE < results - PAGE_SIZE;

		setTotalResults(() => results);
		setMoreResults(() => moreResults);
		setSolves(() => list);
	}, [updateCount, cubeType, scrambleSubset, jsonStr(filters), page, sortBy, sortInverse, selectedCubeId, savedOnly, savedIds]);

	// Reset selection when filters change or mode closed
	useEffect(() => {
		if (!isSelectionMode) {
			setSelectedSolves(new Set());
		}
	}, [isSelectionMode, cubeType, scrambleSubset, jsonStr(filters), selectedCubeId]);

	// Close time filter on outside click
	useEffect(() => {
		function handleClickOutside(event: MouseEvent) {
			if (timeFilterRef.current && !timeFilterRef.current.contains(event.target as Node)) {
				setShowTimeFilter(false);
			}
		}
		if (showTimeFilter) {
			document.addEventListener('mousedown', handleClickOutside);
		} else {
			document.removeEventListener('mousedown', handleClickOutside);
		}
		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
		};
	}, [showTimeFilter]);

	function fetchSolvesWithFilter(removeLimit: boolean = false) {
		const finalFilter = getFinalFilter();

		const options: LokiFetchOptions = {
			sortBy,
			sortInverse: !sortInverse,
		};

		if (!removeLimit) {
			options.offset = page * PAGE_SIZE;
			options.limit = PAGE_SIZE;
		}

		return fetchSolves(finalFilter, options) as any;
	}

	function getFinalFilter(): FilterSolvesOptions {
		const final: FilterSolvesOptions = {
			...filters,
			from_timer: true,
		};
		if (cubeType !== ALL_CUBES_MARKER) {
			final.cube_type = cubeType;
			final.scramble_subset = toStoredSubset(scrambleSubset);
		}
		if (selectedCubeId) {
			final.cube_id = selectedCubeId;
		}
		if (savedOnly) {
			final.id = { $in: savedIds } as any;
		}
		return final;
	}

	function nextPage() {
		if (!moreResults) return;
		setPage(page + 1);
		window.scrollTo(0, 0);
	}

	function prevPage() {
		if (!page) return;
		setPage(page - 1);
		window.scrollTo(0, 0);
	}

	function toggleFilter(name: string, not: boolean = false) {
		const filt = { ...filters };
		const currentValue = filt[name];

		if ((currentValue === false && not) || (currentValue === true && !not)) {
			delete filt[name];
		} else if (currentValue === undefined) {
			filt[name] = !not;
		} else {
			filt[name] = !currentValue;
		}

		setFilters(filt);
	}

	function applyTimeFilter() {
		const filt = { ...filters };

		const timeQuery: any = {};
		let hasCondition = false;

		if (minTime) {
			try {
				const { timeSeconds } = convertTimeStringToSeconds(minTime, false);
				timeQuery.$gte = timeSeconds;
				hasCondition = true;
			} catch (e) {
				// Ignore invalid input
			}
		}
		if (maxTime) {
			try {
				const { timeSeconds } = convertTimeStringToSeconds(maxTime, false);
				timeQuery.$lte = timeSeconds;
				hasCondition = true;
			} catch (e) {
				// Ignore invalid input
			}
		}

		if (hasCondition) {
			filt.time = timeQuery;
		} else {
			delete filt.time;
		}

		setFilters(filt);
		setPage(0);
		setShowTimeFilter(false);
	}

	function clearTimeFilter() {
		setMinTime('');
		setMaxTime('');
		const filt = { ...filters };
		delete filt.time;
		setFilters(filt);
		setPage(0);
		setShowTimeFilter(false);
	}

	const allBuckets = useMemo(() => fetchAllCubeTypesSolved(), [updateCount]);
	const uniqueCubeTypes = useMemo(() => getUniqueCubeTypes(allBuckets), [allBuckets]);
	const subsetsForCurrentCube = useMemo(() => {
		if (cubeType === ALL_CUBES_MARKER) return [];
		return getSubsetsForBuckets(cubeType, allBuckets);
	}, [cubeType, allBuckets]);

	/** A chosen cube of another puzzle goes back to "Tüm küpler" when the type changes (8.2). */
	function dropCubeIfMismatched(nextCubeType: string, nextSubset: string | null) {
		const cube = cubeFilter.findCube(cubeFilterId);
		if (!cube) return;
		if (!cubeFitsPuzzle(cube, puzzleOfBucket(nextCubeType, toStoredSubset(nextSubset)), false)) {
			setCubeFilterId(null);
		}
	}

	function changeCubeType(cubeTypeId: string, subset?: string | null) {
		setPage(0);
		setCubeType(cubeTypeId);
		// Without a subset of its own, the first bucket subset of the new cube_type
		const subs = getSubsetsForBuckets(cubeTypeId, allBuckets);
		const nextSubset = subset !== undefined ? subset : subs[0]?.id ?? null;
		setScrambleSubset(nextSubset);
		dropCubeIfMismatched(cubeTypeId, nextSubset);
	}

	function changeSubset(subset: string | null) {
		setPage(0);
		setScrambleSubset(subset);
		dropCubeIfMismatched(cubeType, subset);
	}

	function selectAllCubes() {
		setPage(0);
		setCubeType(ALL_CUBES_MARKER);
		setScrambleSubset(null);
		// "Tümü" keeps the cube: all of its buckets together, as its profile counts them
	}

	function changeCubeFilter(cubeId: string | null) {
		setPage(0);
		setCubeFilterId(cubeId);
	}

	function changeSortBy(value: keyof Solve) {
		setSortBy(value);
	}

	function toggleSortByOrder() {
		setSortInverse(!sortInverse);
	}

	function viewAsText() {
		const list = fetchSolvesWithFilter(true);

		const byUser = me ? ` by ${me?.username}` : '';

		dispatch(openModal(<HistoryModal showAsText description={`${solveCountText}${byUser}`} solves={list} />));
	}

	function getFilterOptionValue(name: string, key: keyof Solve, not?: boolean): IDropdownOption {
		const filterVal = filters[key];
		let currentValue;

		if (not) {
			currentValue = filterVal === false;
		} else {
			currentValue = filterVal === true;
		}

		return {
			checkbox: true,
			text: name,
			on: currentValue,
			onChange: () => toggleFilter(key, not),
		};
	}

	// Bulk Actions
	function toggleSelectionMode() {
		setIsSelectionMode(!isSelectionMode);
	}

	function toggleSelectSolve(id: string) {
		const newSet = new Set(selectedSolves);
		if (newSet.has(id)) {
			newSet.delete(id);
		} else {
			newSet.add(id);
		}
		setSelectedSolves(newSet);
	}

	function selectAllVisible() {
		const newSet = new Set(selectedSolves);
		solves.forEach(s => newSet.add(s.id));
		setSelectedSolves(newSet);
	}

	function selectAllMatchingFilter() {
		const allMatching = fetchSolves(getFinalFilter()); // No limit
		const newSet = new Set<string>();
		allMatching.forEach((s: any) => newSet.add(s.id));
		setSelectedSolves(newSet);
	}

	function clearSelection() {
		setSelectedSolves(new Set());
	}

	async function deleteSelected() {
		if (selectedSolves.size === 0) return;

		setIsDeleting(true);
		// Convert IDs to Solve objects
		const solvesToDelete = Array.from(selectedSolves).map(id => fetchSolve(id)).filter(s => !!s);

		await deleteMultipleSolvesDb(solvesToDelete);

		setIsDeleting(false);
		setIsSelectionMode(false);
		setSelectedSolves(new Set());
	}

	let body: ReactNode;
	if (solves && solves.length) {
		body = solves.map((solve) => (
			<SolveListRow
				key={solve.id}
				solve={solve}
				saved={savedIds.includes(solve.id)}
				selectionMode={isSelectionMode}
				isSelected={selectedSolves.has(solve.id)}
				onToggleSelect={() => toggleSelectSolve(solve.id)}
			/>
		));
	} else if (solves && !solves.length) {
		body =
			savedOnly && !savedIds.length ? (
				<div className={b('no-saved')}>
					<BookmarkSimple weight="bold" />
					<h3>{t('saved_solves.empty_title')}</h3>
					<p>{t('saved_solves.empty_text')}</p>
				</div>
			) : (
				<Empty text={t('solves_list.no_solves_found')} />
			);
	} else {
		body = <Loading />;
	}

	const filterCount = Object.keys(filters).length;

	let filterText = t('solves_list.filter');
	if (filterCount) {
		filterText = t('solves_list.filter_count', { count: filterCount });
	}

	const hasTimeFilter = !!filters.time;

	return (
		<div className={b()}>
			<PageTitle desktop pageName={t('solves_list.page_title')}>
					<div className="w-full mb-2 flex flex-row flex-wrap items-center justify-center gap-2">
						{/* Bulk Selection Toolbar */}
						{isSelectionMode ? (
							<div className="flex flex-wrap items-center gap-2 w-full animate-in fade-in slide-in-from-top-2 duration-200 p-2 bg-blue-900/20 rounded-lg border border-blue-500/30">
								<Button
									onClick={selectAllMatchingFilter}
									text={t('solves_list.select_all', { count: totalResults })}
									icon={<CheckSquare weight="bold" />}
									small
								/>
								{selectedSolves.size > 0 && (
									<Button
										onClick={clearSelection}
										text={t('solves_list.clear')}
										gray
										small
									/>
								)}
								<div className="grow" />
								<span className="text-sm font-bold text-blue-200 mr-2">
									{t('solves_list.selected_count', { count: selectedSolves.size })}
								</span>
								<Button
									onClick={deleteSelected}
									text={t('solves_list.delete')}
									theme={CommonType.DANGER}
									icon={<Trash weight="bold" />}
									disabled={selectedSolves.size === 0 || isDeleting}
									loading={isDeleting}
									small
								/>
								<Button
									onClick={toggleSelectionMode}
									icon={<X weight="bold" />}
									gray
									small
								/>
							</div>
						) : (
							// Standard Toolbar
							<>
								<Button
									text={t('stats.all')}
									onClick={selectAllCubes}
									primary={isAllCubes}
									transparent={!isAllCubes}
									noMargin
								/>
								{mobileMode ? (
									<>
										<CubePicker
											dropdownProps={{
												openLeft: true,
											}}
											value={isAllCubes ? '' : cubeType}
											cubeTypes={uniqueCubeTypes}
											onChange={(ct) => changeCubeType(ct.id)}
										/>
										{!isAllCubes && (
											<SubsetPicker
												subsets={subsetsForCurrentCube}
												selectedSubset={scrambleSubset}
												onChange={changeSubset}
											/>
										)}
									</>
								) : (
									<BucketPicker
										cubeType={isAllCubes ? null : cubeType}
										subset={scrambleSubset}
										cubeTypes={uniqueCubeTypes}
										subsetsOf={(type) => getSubsetsForBuckets(type, allBuckets)}
										onChange={changeCubeType}
										emptyLabel={t('stats.select_cube')}
									/>
								)}
								{cubeFilter.visible && (
									<CubeFilterPicker
										groups={cubeFilter.groups}
										value={selectedCubeId}
										valueName={cubeFilter.cube?.name ?? null}
										onChange={changeCubeFilter}
									/>
								)}
								{me && (
									<Button
										text={t('saved_solves.filter')}
										icon={<BookmarkSimple weight={savedOnly ? 'fill' : 'bold'} />}
										gray={!savedOnly}
										theme={savedOnly ? CommonType.PRIMARY : undefined}
										onClick={() => {
											setPage(0);
											setSavedOnly(!savedOnly);
										}}
									/>
								)}
								<Dropdown
									openLeft
									text={filterText}
									icon={<Funnel weight="bold" />}
									options={[
										getFilterOptionValue(t('solves_list.plus2_only'), 'plus_two'),
										getFilterOptionValue(t('solves_list.no_plus2'), 'plus_two', true),
										getFilterOptionValue(t('solves_list.dnf_only'), 'dnf'),
										getFilterOptionValue(t('solves_list.no_dnf'), 'dnf', true),
										getFilterOptionValue(t('solves_list.imported'), 'bulk'),
										getFilterOptionValue(t('solves_list.not_imported'), 'bulk', true),
										getFilterOptionValue(t('solves_list.smart_cube'), 'is_smart_cube'),
										getFilterOptionValue(t('solves_list.not_smart_cube'), 'is_smart_cube', true),
									]}
								/>

								{/* Time Filter */}
								<div className="relative" ref={timeFilterRef}>
									<Button
										text={hasTimeFilter ? t('solves_list.time_selected') : t('solves_list.time')}
										icon={<Timer weight="bold" />}
										onClick={() => setShowTimeFilter(!showTimeFilter)}
										gray={!hasTimeFilter}
										theme={hasTimeFilter ? CommonType.PRIMARY : undefined}
									/>
									{showTimeFilter && (
										<div className={b('time-panel')}>
											<div className="flex flex-col gap-1">
												<label className={b('time-label')}>{t('solves_list.min_time')}</label>
												<input
													type="text"
													inputMode="numeric"
													placeholder="700 = 7.00"
													className={b('time-input')}
													value={minTime}
													onChange={(e) => setMinTime(e.target.value)}
													onKeyDown={(e) => e.key === 'Enter' && applyTimeFilter()}
												/>
											</div>
											<div className="flex flex-col gap-1">
												<label className={b('time-label')}>{t('solves_list.max_time')}</label>
												<input
													type="text"
													inputMode="numeric"
													placeholder="1152 = 11.52"
													className={b('time-input')}
													value={maxTime}
													onChange={(e) => setMaxTime(e.target.value)}
													onKeyDown={(e) => e.key === 'Enter' && applyTimeFilter()}
												/>
											</div>
											<div className={b('time-separator')} />
											<div className="flex gap-2">
												<Button
													text={t('solves_list.clear')}
													gray
													small
													fullWidth
													onClick={clearTimeFilter}
												/>
												<Button
													text={t('solves_list.apply')}
													theme={CommonType.PRIMARY}
													small
													fullWidth
													onClick={applyTimeFilter}
												/>
											</div>
										</div>
									)}
								</div>

								<Dropdown
									text={t('solves_list.sort')}
									openLeft
									icon={sortInverse ? <SortAscending weight="bold" /> : <SortDescending weight="bold" />}
									options={[
										{
											text: t('solves_list.date'),
											checkbox: true,
											on: sortBy === 'started_at',
											onChange: () => changeSortBy('started_at'),
										},
										{
											text: t('solves_list.time'),
											checkbox: true,
											on: sortBy === 'time',
											onChange: () => changeSortBy('time'),
										},
										{
											text: t('solves_list.reverse_order'),
											icon: sortInverse ? <SortDescending weight="bold" /> : <SortAscending weight="bold" />,
											onClick: toggleSortByOrder,
										},
									]}
								/>
								<Button disabled={!solves?.length} gray icon={<Share weight="bold" />} onClick={viewAsText} />
								<Button
									text={t('solves_list.edit')}
									icon={<ListChecks weight="bold" />}
									onClick={toggleSelectionMode}
									disabled={!solves?.length}
								/>
								<ResultCount value={solveCountText} />
							</>
						)}
					</div>
				</PageTitle>

			<div className="w-full px-2 mx-auto flex max-w-2xl lg:max-w-6xl flex-col gap-2">
				<div className={b('list')}>{body}</div>
				<div className={b('pagination')}>
					<Button
						onClick={prevPage}
						text={t('solves_list.previous')}
						disabled={page === 0}
						theme={page > 0 ? CommonType.PRIMARY : null}
					/>
					<p>
						{t('solves_list.page_info', { current: page + 1, total: Math.ceil(totalResults / 25) || 1 })}
					</p>
					<Button
						onClick={nextPage}
						text={t('solves_list.next')}
						disabled={!moreResults}
						theme={page > 0 ? CommonType.PRIMARY : null}
					/>
				</div>
			</div>
		</div>
	);
}
