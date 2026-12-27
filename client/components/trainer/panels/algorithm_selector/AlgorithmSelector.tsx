/**
 * One category's page (/trainer/algorithms/<slug>): its cases in a table, what the user knows of
 * them, and Start in a bar that stays on the screen. The case that is open stands beside the
 * table on a wide screen, in a sheet on the rest. The category's texts are under the table: the
 * cases come first. The category itself comes from the address (useTrainerUrlSync).
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useDispatch as useReduxDispatch} from 'react-redux';
import {Link, useLocation} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {Info} from 'phosphor-react';
import block from '../../../../styles/bem';
import {openModal} from '../../../../actions/general';
import {useGeneral} from '../../../../util/hooks/useGeneral';
import {useIsMobile} from '../../../../util/hooks/useIsMobile';
import {useTrainerDb} from '../../../../util/hooks/useTrainerDb';
import {getDefaultFrontFace, isIsometricCategory, isLLCategory} from '../../../../util/trainer/algorithm_engine';
import {caseRows, filterRows, hasGroupHeads, sortRows} from '../../../../util/trainer/case_rows';
import type {CaseFilter, CaseRow, CaseSort} from '../../../../util/trainer/case_rows';
import {LARGE_CATEGORIES, categoryInfoKey} from '../../../../util/trainer/catalog';
import {categoryHeading, categoryText, relatedCategories} from '../../../../util/trainer/category_page';
import {useIsometricPatternsReady} from '../../../../util/trainer/isometric_patterns';
import {useLLPatternsReady} from '../../../../util/trainer/ll_patterns';
import {usePuzzlePatternsReady} from '../../../../util/trainer/puzzle_patterns';
import {canStudyWithSmartCube, checkedKey} from '../../../../util/trainer/set_queue';
import {shownStudyMode} from '../../../../util/trainer/study_mode';
import {cardOf, libraryCases} from '../../../../util/trainer/study_summary';
import {categoryToSlug} from '../../../../util/trainer/url/category_slug';
import {buildAlgorithmsPath, keepLanguageParam} from '../../../../util/trainer/url/trainer_url';
import InfoSections from '../../../common/info_sections/InfoSections';
import '../../../common/info_sections/InfoSections.scss';
import {useTrainerContext} from '../../TrainerContext';
import {getSavedAlgorithms, useAlgorithmData} from '../../hooks/useAlgorithmData';
import {studySwitchPlacement} from '../../hub/hub_rules';
import StudyModeSwitch from '../../hub/StudyModeSwitch';
import {useBreakpoint} from '../../recognition/hooks/useBreakpoint';
import TrainerToolbar from '../../toolbar/TrainerToolbar';
import CaseFilters from './CaseFilters';
import CaseInspector, {CaseSheet} from './CaseInspector';
import CaseTable from './CaseTable';
import PdfButton from './PdfButton';
import StudyBar from './StudyBar';
import './CasePage.scss';

const b = block('trainer-cases');

/** The open case fits beside the table ($bp-xl). */
const WIDE = '(min-width: 1280px)';

/** The category's cases. Expanding 1LLL's 3,397 algorithms takes a while: only when they change. */
function useCategoryRows(category: string): CaseRow[] {
	const dbVersion = useTrainerDb();
	const source = useMemo(() => JSON.stringify(getSavedAlgorithms()[category] ?? []), [category, dbVersion]);
	const cases = useMemo(() => libraryCases({[category]: JSON.parse(source)}), [category, source]);
	return useMemo(() => caseRows(cases), [cases, dbVersion]);
}

export default function AlgorithmSelector() {
	const {t} = useTranslation();
	const reduxDispatch = useReduxDispatch();
	const {search} = useLocation();
	const {state, dispatch} = useTrainerContext();
	const {selectedCategory, selectedSubsets, checkedAlgorithms, options} = state;
	const {categories} = useAlgorithmData();
	const phone = useIsMobile();
	const wide = useBreakpoint(WIDE);
	const switchRow = studySwitchPlacement('selection', useGeneral('mobile_mode')) === 'row';
	const scrollRef = useRef<HTMLDivElement>(null);
	const textsRef = useRef<HTMLDivElement>(null);
	const llReady = useLLPatternsReady();
	const puzzleReady = usePuzzlePatternsReady();
	const isometricReady = useIsometricPatternsReady();

	const [shown, setShown] = useState<Pick<CaseFilter, 'status' | 'slot'>>({status: 'all', slot: null});
	const [sort, setSort] = useState<CaseSort | null>(null);
	const [openKey, setOpenKey] = useState<string | null>(null);

	const rows = useCategoryRows(selectedCategory);
	const inGroups = useMemo(
		() => filterRows(rows, {status: 'all', slot: shown.slot, subsets: selectedSubsets}),
		[rows, shown.slot, selectedSubsets]
	);
	const listed = useMemo(
		() => sortRows(filterRows(inGroups, {status: shown.status, slot: null, subsets: []}), sort),
		[inGroups, shown.status, sort]
	);
	const grouped = useMemo(() => !sort && hasGroupHeads(rows), [sort, rows]);

	const checkedKeys = useMemo(() => new Set(checkedAlgorithms.map(checkedKey)), [checkedAlgorithms]);
	// The rows are drawn once: what they call reads the current selection from here.
	const checkedRef = useRef(checkedAlgorithms);
	checkedRef.current = checkedAlgorithms;

	// "Select what I am learning" (trainer settings) keeps the selection on the learning cases, and
	// switched off it clears them. A selection made by hand ends it without clearing anything.
	const selectsLearning = useRef(options.selectLearning);
	useEffect(() => {
		if (options.selectLearning) {
			selectsLearning.current = true;
			const learning = inGroups.filter((row) => row.status === 1);
			if (inGroups.length) dispatch({type: 'SET_CHECKED_ALGORITHMS', payload: learning.map(cardOf)});
		} else if (selectsLearning.current) {
			selectsLearning.current = false;
			dispatch({type: 'SET_CHECKED_ALGORITHMS', payload: []});
		}
	}, [options.selectLearning, inGroups, dispatch]);

	const select = useCallback(
		(changed: CaseRow[], on: boolean) => {
			if (selectsLearning.current) {
				selectsLearning.current = false;
				dispatch({type: 'SET_OPTIONS', payload: {selectLearning: false}});
			}
			const keys = new Set(changed.map(checkedKey));
			const others = checkedRef.current.filter((card) => !keys.has(checkedKey(card)));
			dispatch({type: 'SET_CHECKED_ALGORITHMS', payload: on ? [...others, ...changed.map(cardOf)] : others});
		},
		[dispatch]
	);

	/** A selected case is studied with the algorithm just chosen for it. */
	const changeAlgorithm = (row: CaseRow, algorithm: string) => {
		const key = checkedKey(row);
		if (!checkedRef.current.some((card) => checkedKey(card) === key)) return;
		dispatch({
			type: 'SET_CHECKED_ALGORITHMS',
			payload: checkedRef.current.map((card) => (checkedKey(card) === key ? {...card, algorithm} : card)),
		});
	};

	const turned = isLLCategory(selectedCategory) || isIsometricCategory(selectedCategory);
	const {topFace} = options;
	const frontFace = turned ? getDefaultFrontFace(topFace) : options.frontFace;

	const openCase = (row: CaseRow) => {
		const key = checkedKey(row);
		setOpenKey(key);
		if (wide) return;
		reduxDispatch(
			openModal(
				<CaseSheet
					row={row}
					topFace={topFace}
					frontFace={frontFace}
					checked={checkedRef.current.some((card) => checkedKey(card) === key)}
					onCheck={(on) => select([row], on)}
					onAlgorithm={(algorithm) => changeAlgorithm(row, algorithm)}
				/>,
				{title: row.label, width: 420}
			)
		);
	};
	const openRef = useRef(openCase);
	openRef.current = openCase;
	const onOpen = useCallback((row: CaseRow) => openRef.current(row), []);

	// A cold category address, until the library names the category.
	if (!selectedCategory) return <TrainerToolbar />;

	const opened = rows.find((row) => checkedKey(row) === openKey) ?? listed[0] ?? rows[0];
	const learned = rows.filter((row) => row.status === 2).length;
	const learning = rows.filter((row) => row.status === 1).length;
	const share = (count: number) => ({width: `${(count / Math.max(1, rows.length)) * 100}%`});

	// The first paragraph introduces the page on a computer; a phone starts with the cases.
	const text = categoryText(selectedCategory, t);
	const infoKey = `trainer.cat_info.${categoryInfoKey(selectedCategory)}`;
	const infoTitle = t(`${infoKey}.title`, {defaultValue: ''});
	const info = t(`${infoKey}.desc`, {defaultValue: ''}).split('\n\n').filter(Boolean);
	const intro = text ? text.intro : info;
	const below = phone ? intro : intro.slice(1);
	const heading = <h1 className={b('title')}>{categoryHeading(selectedCategory, rows.length, t)}</h1>;
	const hasTexts = !!text || below.length > 0;

	// Smart Cube mode turns a category it cannot run back to the list.
	const smart = shownStudyMode(state) === 'smart';
	const related = relatedCategories(selectedCategory, categories).filter((name) => !smart || canStudyWithSmartCube(name));

	const pdf = (
		<PdfButton
			category={selectedCategory}
			cases={checkedAlgorithms.length ? checkedAlgorithms : listed}
			topFace={topFace}
			frontFace={frontFace}
			disabled={
				!checkedAlgorithms.length &&
				(!listed.length || (LARGE_CATEGORIES.has(selectedCategory) && listed.length === rows.length))
			}
		/>
	);

	return (
		<div className={b()}>
			<TrainerToolbar
				extra={
					phone ? (
						<>
							{hasTexts ? (
								<button
									type="button"
									className={b('info')}
									aria-label={t('trainer.cases.about')}
									title={t('trainer.cases.about')}
									onClick={() => textsRef.current?.scrollIntoView({behavior: 'smooth'})}
								>
									<Info size={20} />
								</button>
							) : null}
							{pdf}
						</>
					) : null
				}
			/>
			<div ref={scrollRef} className={b('scroll')}>
				<div className={b('page')}>
					{switchRow ? <StudyModeSwitch block /> : null}
					<header className={b('head')}>
						{phone ? null : (
							<div className={b('intro')}>
								{heading}
								{intro[0] ? <p className={b('intro-text')}>{intro[0]}</p> : null}
							</div>
						)}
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
					</header>

					<div className={b('card')}>
						<CaseFilters
							rows={rows}
							filter={{...shown, subsets: selectedSubsets}}
							onFilter={({subsets, ...change}) => {
								if (subsets) dispatch({type: 'SET_SUBSETS', payload: subsets});
								setShown((now) => ({...now, ...change}));
							}}
							phone={phone}
							pdf={pdf}
						/>
						<div className={b('main')}>
							<div className={b('list')}>
								<CaseTable
									rows={listed}
									grouped={grouped}
									sort={sort}
									onSort={setSort}
									checkedKeys={checkedKeys}
									openKey={wide && opened ? checkedKey(opened) : null}
									phone={phone}
									scrollRef={scrollRef}
									topFace={topFace}
									frontFace={frontFace}
									patterns={llReady && puzzleReady && isometricReady}
									onOpen={onOpen}
									onCheck={select}
								/>
								{listed.length ? null : (
									<p className={b('empty')}>
										{shown.status === 'slow' && !rows.some((row) => row.slow)
											? t('trainer.menu.slowest_none')
											: t('trainer.cases.no_match')}
									</p>
								)}
							</div>
							{wide && opened ? (
								<aside className={b('inspector')}>
									<div className={b('open')}>
										<CaseInspector
											key={checkedKey(opened)}
											row={opened}
											topFace={topFace}
											frontFace={frontFace}
											onAlgorithm={(algorithm) => changeAlgorithm(opened, algorithm)}
										/>
									</div>
								</aside>
							) : null}
						</div>
					</div>

					<div ref={textsRef} className={b('texts')}>
						{phone ? heading : null}
						{text ? (
							<>
								{below.map((paragraph) => (
									<p key={paragraph} className={b('text')}>
										{paragraph}
									</p>
								))}
								<InfoSections sections={text.sections} />
							</>
						) : below.length ? (
							<InfoSections sections={[{title: infoTitle, body: below}]} />
						) : null}
						{related.length > 0 ? (
							<nav aria-labelledby="trainer-related-sets">
								<h2 id="trainer-related-sets" className={b('related-title')}>
									{t('trainer.cat_page.related')}
								</h2>
								<ul className={b('related')}>
									{related.map((name) => (
										<li key={name}>
											<Link
												className={b('related-link')}
												to={keepLanguageParam(
													buildAlgorithmsPath(null, {cat: categoryToSlug(name), mode: smart ? 'smart' : null}),
													search
												)}
											>
												{name}
											</Link>
										</li>
									))}
								</ul>
							</nav>
						) : null}
					</div>
				</div>
			</div>
			<StudyBar
				cards={checkedAlgorithms}
				onClear={() => select(rows, false)}
				onStart={() => dispatch({type: 'SET_VIEW', payload: 'training'})}
			/>
		</div>
	);
}
