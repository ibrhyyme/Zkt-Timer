/**
 * CaseBrowser: the filters over the case table and the open case, beside the table on a wide
 * screen and in a sheet on the rest. A category's page, a set's page and the set picker show
 * their cases with it; what is selected and what an algorithm change does is the page's.
 */
import React, {useCallback, useMemo, useRef, useState} from 'react';
import type {ComponentProps} from 'react';
import {useDispatch} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {X} from 'phosphor-react';
import block from '../../../../styles/bem';
import {openModal} from '../../../../actions/general';
import {getEffectiveOrientation} from '../../../../util/trainer/algorithm_engine';
import {filterRows, sortRows} from '../../../../util/trainer/case_rows';
import type {CaseFilter, CaseRow, CaseSort} from '../../../../util/trainer/case_rows';
import {useIsometricPatternsReady} from '../../../../util/trainer/isometric_patterns';
import {useLLPatternsReady} from '../../../../util/trainer/ll_patterns';
import {usePuzzlePatternsReady} from '../../../../util/trainer/puzzle_patterns';
import {checkedKey} from '../../../../util/trainer/set_queue';
import {useTrainerContext} from '../../TrainerContext';
import {useBreakpoint} from '../../recognition/hooks/useBreakpoint';
import CaseFilters from './CaseFilters';
import CaseInspector, {CaseSheet} from './CaseInspector';
import type {SetCase} from './CaseInspector';
import CaseTable from './CaseTable';
import './CasePage.scss';

const b = block('trainer-cases');

/** The open case fits beside the table ($bp-xl). */
const WIDE = '(min-width: 1280px)';

/** The rows the filters and the sorting leave. `groups`: the picked groups, none for all. */
export function useCaseList(rows: CaseRow[], groups: string[]) {
	const [shown, setShown] = useState<Pick<CaseFilter, 'status' | 'slot'>>({status: 'all', slot: null});
	const [sort, setSort] = useState<CaseSort | null>(null);
	const inGroups = useMemo(() => filterRows(rows, {status: 'all', slot: shown.slot, groups}), [rows, shown.slot, groups]);
	const listed = useMemo(
		() => sortRows(filterRows(inGroups, {status: shown.status, slot: null, groups: []}), sort),
		[inGroups, shown.status, sort]
	);
	return {shown, setShown, sort, setSort, inGroups, listed};
}

/** "20 learned, 2 learning, 2 left" over its bar. */
export function CaseProgress({rows}: {rows: CaseRow[]}) {
	const {t} = useTranslation();
	const learned = rows.filter((row) => row.status === 2).length;
	const learning = rows.filter((row) => row.status === 1).length;
	const share = (count: number) => ({width: `${(count / Math.max(1, rows.length)) * 100}%`});
	return (
		<div className={b('progress')}>
			<p className={b('progress-text')}>
				<strong>{t('trainer.cases.learned_n', {n: learned})}</strong>
				<span>{t('trainer.cases.learning_n', {n: learning})}</span>
				<span>{t('trainer.cases.left_n', {n: rows.length - learned - learning})}</span>
			</p>
			<div className={b('progress-bar')} aria-hidden="true">
				<span className={b('progress-learned')} style={share(learned)} />
				<span className={b('progress-learning')} style={share(learning)} />
			</div>
		</div>
	);
}

type FilterProps = ComponentProps<typeof CaseFilters>;
type TableProps = ComponentProps<typeof CaseTable>;

interface Props
	extends Pick<FilterProps, 'rows' | 'slots' | 'coloursOf' | 'phone' | 'actions'>,
		Pick<TableProps, 'grouped' | 'checkedKeys' | 'lockedKeys' | 'freshKeys' | 'notes' | 'scrollRef' | 'onCheck'> {
	list: ReturnType<typeof useCaseList>;
	/** What a group is ("Subset", "Category"), the picked ones, and a change of them. */
	groupName: string;
	groups: string[];
	onGroups: (groups: string[]) => void;
	/** Without the filters: search results, best first. */
	bare?: boolean;
	/** Without the open case beside the table: a press opens the sheet on every screen. */
	sheetOnly?: boolean;
	/** The case belongs to a set. */
	setCase?: (row: CaseRow) => SetCase;
	/** The case has a new algorithm, as the trainer writes it. */
	onAlgorithm?: (row: CaseRow, algorithm: string) => void;
}

export default function CaseBrowser({
	rows,
	list,
	groupName,
	groups,
	onGroups,
	slots,
	coloursOf,
	actions,
	bare = false,
	sheetOnly = false,
	setCase,
	onAlgorithm,
	grouped,
	phone,
	...table
}: Props) {
	const {t} = useTranslation();
	const dispatch = useDispatch();
	const {topFace, frontFace} = getEffectiveOrientation(useTrainerContext().state.options);
	const beside = useBreakpoint(WIDE) && !sheetOnly;
	const llReady = useLLPatternsReady();
	const puzzleReady = usePuzzlePatternsReady();
	const isometricReady = useIsometricPatternsReady();
	const [openKey, setOpenKey] = useState<string | null>(null);

	const {listed, shown, setShown, sort, setSort} = list;
	const {checkedKeys, lockedKeys, onCheck} = table;
	const caseProps = (row: CaseRow) => ({
		row,
		topFace,
		frontFace,
		set: setCase?.(row),
		onAlgorithm: (algorithm: string) => onAlgorithm?.(row, algorithm),
	});

	const openCase = (row: CaseRow) => {
		const key = checkedKey(row);
		setOpenKey(key);
		if (beside) return;
		dispatch(
			openModal(
				<CaseSheet
					{...caseProps(row)}
					checked={checkedKeys.has(key)}
					onCheck={lockedKeys?.has(key) ? null : (on) => onCheck([row], on)}
				/>,
				{title: row.label, width: 420}
			)
		);
	};
	// The rows are drawn once: a press reads the current selection from here.
	const openRef = useRef(openCase);
	openRef.current = openCase;
	const onOpen = useCallback((row: CaseRow) => openRef.current(row), []);

	const opened = rows.find((row) => checkedKey(row) === openKey) ?? listed[0] ?? rows[0];
	const openedProps = beside && opened ? caseProps(opened) : null;

	return (
		<>
			{bare ? null : (
				<CaseFilters
					rows={rows}
					groupName={groupName}
					slots={slots}
					coloursOf={coloursOf}
					filter={{...shown, groups}}
					onFilter={({groups: picked, ...change}) => {
						if (picked) onGroups(picked);
						setShown((now) => ({...now, ...change}));
					}}
					phone={phone}
					actions={actions}
				/>
			)}
			<div className={b('main', {bare})}>
				<div className={b('list')}>
					<CaseTable
						{...table}
						rows={listed}
						grouped={grouped && !sort}
						sort={sort}
						onSort={setSort}
						openKey={openedProps ? checkedKey(opened) : null}
						phone={phone}
						topFace={topFace}
						frontFace={frontFace}
						patterns={llReady && puzzleReady && isometricReady}
						onOpen={onOpen}
					/>
					{listed.length ? null : (
						<p className={b('empty')}>
							{shown.status === 'slow' && !rows.some((row) => row.slow)
								? t('trainer.menu.slowest_none')
								: t('trainer.cases.no_match')}
						</p>
					)}
				</div>
				{openedProps ? (
					<aside className={b('inspector')}>
						<div className={b('open')}>
							<CaseInspector key={checkedKey(opened)} {...openedProps} />
							{openedProps.set?.onRemove ? (
								<div className={b('part')}>
									<button
										type="button"
										className={b('other')}
										disabled={!!openedProps.set.offNote}
										title={openedProps.set.offNote}
										onClick={openedProps.set.onRemove}
									>
										<X size={14} weight="bold" />
										{t('trainer.sets.remove_from_set')}
									</button>
								</div>
							) : null}
						</div>
					</aside>
				) : null}
			</div>
		</>
	);
}
