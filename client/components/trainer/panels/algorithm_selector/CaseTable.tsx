/**
 * CaseTable: the cases of a category page, a row each under their group's head. The box at the
 * start of a row selects the case for studying, a press elsewhere opens it. A phone shows the
 * picture, the name, the Ao5 and the mark; the rest is a press away.
 *
 * Up to 200 rows are all in the page, for the browser's search and for search engines (hence the
 * algorithms of the phone's rows too). A longer table draws only the rows on screen
 * (row_window.ts), so the heights here are fixed.
 */
import React, {memo, useEffect, useMemo, useRef, useState} from 'react';
import type {CSSProperties, RefObject} from 'react';
import {useTranslation} from 'react-i18next';
import {BookmarkSimple, CaretDown, CaretUp, Check, Minus} from 'phosphor-react';
import block from '../../../../styles/bem';
import {formatLastUsed} from '../../../settings/cubes/cube_labels';
import {checkedKey} from '../../../../util/trainer/set_queue';
import {casePictureLabel, hasCategoryText} from '../../../../util/trainer/category_page';
import {subsetLabel} from '../../../../util/trainer/subset_label';
import {caseTitle, formatCaseTime, nextSort, tableItems} from '../../../../util/trainer/case_rows';
import type {CaseRow, CaseSort, SortColumn} from '../../../../util/trainer/case_rows';
import {rowTops, rowWindow} from '../../../../util/trainer/row_window';
import CasePattern from '../../common/CasePattern';
import {setLearnedStatus} from '../../hooks/useAlgorithmData';
import type {CubeFace, LearnedStatus} from '../../types';
import {MARK_LABELS} from './CaseInspector';

const b = block('trainer-cases');

const ALL_ROWS_UP_TO = 200;
/** Rows drawn above and below the screen, so a fast scroll does not outrun them. */
const EXTRA_ROWS = 12;
const HEAD_HEIGHT = 34;
const ROW_HEIGHT = 48;
const PHONE_ROW_HEIGHT = 54;

function CheckBox({checked, some = false, label, onChange}: {checked: boolean; some?: boolean; label: string; onChange: (on: boolean) => void}) {
	return (
		<label className={b('check')} onClick={(e) => e.stopPropagation()}>
			<input
				type="checkbox"
				className={b('check-input')}
				checked={checked}
				aria-label={label}
				ref={(input) => {
					if (input) input.indeterminate = some;
				}}
				onChange={(e) => onChange(e.target.checked)}
			/>
			<span className={b('check-box', {on: checked || some})} aria-hidden="true">
				{checked ? <Check size={12} weight="bold" /> : some ? <Minus size={12} weight="bold" /> : null}
			</span>
		</label>
	);
}

interface RowProps {
	row: CaseRow;
	checked: boolean;
	open: boolean;
	topFace: CubeFace;
	frontFace: CubeFace;
	/** Draws the row again when the pattern files are there. */
	patterns: boolean;
	onOpen: (row: CaseRow) => void;
	onCheck: (rows: CaseRow[], on: boolean) => void;
}

const CaseTableRow = memo(function CaseTableRow({row, checked, open, topFace, frontFace, onOpen, onCheck}: RowProps) {
	const {t, i18n} = useTranslation();
	const slot = row.slot ? t(`trainer.f2l_slot_${row.slot}`) : '';
	const name = caseTitle(row.name, t);
	const last = formatLastUsed(row.last, i18n.language);
	const mark = t(MARK_LABELS[row.status]);

	return (
		<div role="row" className={b('row', {checked, open})} onClick={() => onOpen(row)}>
			<span role="cell" className={b('cell', {check: true})}>
				<CheckBox checked={checked} label={name} onChange={(on) => onCheck([row], on)} />
			</span>
			<span role="cell" className={b('cell', {pic: true})}>
				<CasePattern
					category={row.category}
					algorithm={row.algorithm}
					topFace={topFace}
					frontFace={frontFace}
					label={hasCategoryText(row.category) ? casePictureLabel(row.category, row.name, row.subset, t) : undefined}
					fit
				/>
			</span>
			<span role="cell" className={b('cell', {name: true})}>
				<button type="button" className={b('name')} title={row.name}>
					{row.label}
				</button>
				<span className={b('detail')}>
					{slot ? <span className={b('slot')}>{slot}</span> : null}
					<span className={b('studied')}>{last || t('trainer.cases.never')}</span>
				</span>
			</span>
			<span role="cell" className={b('cell', {alg: true})}>
				<span className={b('alg')}>{row.algorithm}</span>
			</span>
			<span role="cell" className={b('cell', {best: true})}>{formatCaseTime(row.best)}</span>
			<span role="cell" className={b('cell', {ao5: true})}>{formatCaseTime(row.ao5)}</span>
			<span role="cell" className={b('cell', {solves: true})}>{row.solves || '-'}</span>
			<span role="cell" className={b('cell', {last: true})}>{last || '-'}</span>
			<span role="cell" className={b('cell', {status: true})}>
				<button
					type="button"
					className={b('mark', {learning: row.status === 1, learned: row.status === 2})}
					aria-label={`${name}: ${mark}`}
					title={t('trainer.card_learned_status')}
					onClick={(e) => {
						e.stopPropagation();
						setLearnedStatus(row.algId, ((row.status + 1) % 3) as LearnedStatus);
					}}
				>
					<BookmarkSimple size={18} weight={row.status ? 'fill' : 'regular'} aria-hidden="true" />
					<span className={b('mark-text')}>{mark}</span>
				</button>
			</span>
		</div>
	);
});

interface Props extends Pick<RowProps, 'topFace' | 'frontFace' | 'patterns' | 'onOpen' | 'onCheck'> {
	/** The filtered rows, sorted. */
	rows: CaseRow[];
	grouped: boolean;
	sort: CaseSort | null;
	onSort: (sort: CaseSort | null) => void;
	/** Keys of the selected cases (checkedKey). */
	checkedKeys: Set<string>;
	openKey: string | null;
	phone: boolean;
	/** The page's scroll container. */
	scrollRef: RefObject<HTMLDivElement>;
}

export default function CaseTable({rows, grouped, sort, onSort, checkedKeys, openKey, phone, scrollRef, ...row}: Props) {
	const {t} = useTranslation();
	const bodyRef = useRef<HTMLDivElement>(null);
	const items = useMemo(() => tableItems(rows, grouped), [rows, grouped]);
	const rowHeight = phone ? PHONE_ROW_HEIGHT : ROW_HEIGHT;
	const tops = useMemo(
		() => rowTops(items.map((item) => (item.kind === 'group' ? HEAD_HEIGHT : rowHeight))),
		[items, rowHeight]
	);

	const windowed = rows.length > ALL_ROWS_UP_TO;
	const [range, setRange] = useState<[number, number]>([0, 2 * EXTRA_ROWS]);
	useEffect(() => {
		const scroller = scrollRef.current;
		if (!windowed || !scroller) return;
		const update = () => {
			const top = scroller.getBoundingClientRect().top - bodyRef.current!.getBoundingClientRect().top;
			const next = rowWindow(tops, top, scroller.clientHeight, EXTRA_ROWS);
			setRange((now) => (now[0] === next[0] && now[1] === next[1] ? now : next));
		};
		update();
		scroller.addEventListener('scroll', update, {passive: true});
		window.addEventListener('resize', update);
		return () => {
			scroller.removeEventListener('scroll', update);
			window.removeEventListener('resize', update);
		};
	}, [windowed, tops, scrollRef]);
	const start = windowed ? Math.min(range[0], items.length) : 0;
	const end = windowed ? Math.min(range[1], items.length) : items.length;

	const countChecked = (list: CaseRow[]) => list.filter((item) => checkedKeys.has(checkedKey(item))).length;
	const checkedCount = useMemo(() => countChecked(rows), [rows, checkedKeys]);

	const heading = (column: SortColumn, label: string) => {
		const on = sort?.column === column;
		return (
			<span
				role="columnheader"
				aria-sort={on ? (sort!.desc ? 'descending' : 'ascending') : 'none'}
				className={b('cell', {[column]: true, head: true})}
			>
				<button type="button" className={b('sort', {on})} onClick={() => onSort(nextSort(sort, column))}>
					{on ? sort!.desc ? <CaretDown size={11} weight="bold" /> : <CaretUp size={11} weight="bold" /> : null}
					{label}
				</button>
			</span>
		);
	};
	const allLabel = t('trainer.cases.select_all', {n: rows.length});

	return (
		<div
			role="table"
			aria-rowcount={rows.length}
			className={b('table')}
			style={{'--row-h': `${rowHeight}px`, '--head-h': `${HEAD_HEIGHT}px`} as CSSProperties}
		>
			<div role="row" className={b('row', {head: true})}>
				<span role="columnheader" className={b('cell', {check: true, head: true})}>
					<CheckBox
						checked={rows.length > 0 && checkedCount === rows.length}
						some={checkedCount > 0 && checkedCount < rows.length}
						label={allLabel}
						onChange={(on) => row.onCheck(rows, on)}
					/>
				</span>
				<span className={b('cell', {all: true, head: true})}>{allLabel}</span>
				<span role="columnheader" className={b('cell', {alg: true, head: true})}>
					{t('trainer.sets.picker.algorithm_chip')}
				</span>
				{heading('best', t('trainer.card_best'))}
				{heading('ao5', t('trainer.card_ao5'))}
				{heading('solves', t('trainer.cases.solves'))}
				{heading('last', t('trainer.cases.last'))}
				{heading('status', t('trainer.cases.status'))}
			</div>
			<div ref={bodyRef} role="rowgroup" className={b('body')} style={{paddingTop: tops[start], paddingBottom: tops[items.length] - tops[end]}}>
				{items.slice(start, end).map((item) => {
					if (item.kind === 'case') {
						const key = checkedKey(item.row);
						return <CaseTableRow key={key} row={item.row} checked={checkedKeys.has(key)} open={openKey === key} {...row} />;
					}
					const name = subsetLabel(t, item.subset);
					const picked = countChecked(item.rows);
					return (
						<div key={`group ${item.subset}`} role="row" className={b('row', {group: true})}>
							<span role="cell" className={b('cell', {check: true})}>
								<CheckBox
									checked={picked === item.rows.length}
									some={picked > 0 && picked < item.rows.length}
									label={name}
									onChange={(on) => row.onCheck(item.rows, on)}
								/>
							</span>
							<h2 role="cell" className={b('group')}>{name}</h2>
							<span role="cell" className={b('group-count')}>
								{t('trainer.catalog.progress', {learned: item.learned, total: item.rows.length})}
							</span>
						</div>
					);
				})}
			</div>
		</div>
	);
}
