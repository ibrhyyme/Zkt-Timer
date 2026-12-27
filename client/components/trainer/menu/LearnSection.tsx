/**
 * LearnSection: algorithms by puzzle and category. A section of the menu, and the whole of the
 * category list page (/trainer/algorithms).
 *
 * Puzzle buttons over the puzzle's categories (one row that scrolls sideways on a phone). The studied ones come first, the last one in front;
 * the rest keep the library's order. The very large categories (1LLL, ZBLL, OLLCP, VLS) sit in a
 * section of their own. A card is a link to the category's page. The puzzle is not in the address:
 * it follows the category the user came back from, else the one last opened on this device.
 */
import React, {useEffect, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {CaretDown} from 'phosphor-react';
import block from '../../../styles/bem';
import {useIsMobile} from '../../../util/hooks/useIsMobile';
import {menuStudyMode} from '../../../util/trainer/study_mode';
import {buildAlgorithmsPath} from '../../../util/trainer/url/trainer_url';
import {categoryToSlug} from '../../../util/trainer/url/category_slug';
import {
	catalogPuzzles,
	catalogSections,
	categoryDisplayName,
	categoryInfoKey,
	categoryLongName,
	readCatalogPuzzle,
	studiedFirst,
	writeCatalogPuzzle,
} from '../../../util/trainer/catalog';
import {CUBE_TYPE_PUZZLE, cubeTypeOfCategory} from '../../../../shared/trainer/alg_sets';
import type {TrainerCubeType} from '../../../../shared/trainer/alg_sets';
import {useLLPatternsReady} from '../../../util/trainer/ll_patterns';
import {usePuzzlePatternsReady} from '../../../util/trainer/puzzle_patterns';
import {useIsometricPatternsReady} from '../../../util/trainer/isometric_patterns';
import Sq1Renderer from '../../modules/scramble/Sq1Renderer';
import LoadingIcon from '../../common/LoadingIcon';
import {useTrainerContext} from '../TrainerContext';
import CaseThumb from './CaseThumb';
import type {MenuData} from './menu_data';
import './TrainerMenu.scss';

const b = block('trainer-menu');

const CSP_TRACE_PATH = '/trainer/csp-trace';
// Any scrambled Square-1 will do for the card's picture (this one is back in cube shape).
const CSP_CARD_SCRAMBLE = '(1,0)/ (-1,-1)/ (3,0)/ (-2,-5)/ (0,-3)/ (-1,0)';
/** Categories a phone shows before "All categories". */
const PHONE_CARDS = 4;

interface Props {
	data: MenuData | null;
	/** On the menu: with the section's title, and a phone shows the first categories only. */
	titled?: boolean;
}

export default function LearnSection({data, titled = false}: Props) {
	const {t} = useTranslation();
	const {state} = useTrainerContext();
	const phone = useIsMobile();
	// Re-render when the pattern files are loaded.
	useLLPatternsReady();
	usePuzzlePatternsReady();
	useIsometricPatternsReady();

	const mode = menuStudyMode(state);
	const puzzles = catalogPuzzles(Object.keys(data?.categories ?? {}), mode);
	const [picked, setPicked] = useState<string | null>(() =>
		state.selectedCategory ? cubeTypeOfCategory(state.selectedCategory) : readCatalogPuzzle()
	);
	const [allOf, setAllOf] = useState<string | null>(null);
	// A remembered puzzle Smart Cube mode cannot show (2x2...) falls back to the first one.
	const puzzle = puzzles.find((p) => p === picked) ?? puzzles[0] ?? null;

	// A phone's row opens with the picked puzzle in sight.
	const pickedRef = useRef<HTMLButtonElement>(null);
	const ready = !!data;
	useEffect(() => {
		const row = pickedRef.current?.parentElement;
		if (row) row.scrollLeft = pickedRef.current!.offsetLeft - (row.clientWidth - pickedRef.current!.offsetWidth) / 2;
	}, [ready, phone]);

	const pickPuzzle = (next: TrainerCubeType) => {
		setPicked(next);
		writeCatalogPuzzle(next);
	};

	const title = titled ? <h2 className={b('section-title')}>{t('trainer.menu.learn')}</h2> : null;

	// The library's first load on this device (later visits have it at once).
	if (!data || !puzzle) {
		return (
			<section className={b('section', {learn: true})}>
				{title}
				<div className={b('loading')}>
					<LoadingIcon />
				</div>
			</section>
		);
	}

	const {categories: stats} = data.summary;
	const sections = catalogSections(Object.keys(data.categories), puzzle);
	const lastStudied = (category: string) => stats[category].lastStudied;
	const regular = studiedFirst(sections.regular, lastStudied);
	const large = studiedFirst(sections.large, lastStudied);
	const count = regular.length + large.length;
	const cut = titled && phone && allOf !== puzzle && count > PHONE_CARDS + 1;

	const renderCard = (category: string) => {
		const {cover, total} = data.categories[category];
		const {learned, learning} = stats[category];
		const name = categoryDisplayName(category);
		const longName = categoryLongName(category, t(`trainer.cat_info.${categoryInfoKey(category)}.title`, {defaultValue: ''}));
		const progress = t('trainer.catalog.progress', {learned, total});
		return (
			<Link
				key={category}
				className={b('category')}
				to={buildAlgorithmsPath(null, {cat: categoryToSlug(category), mode})}
				aria-label={longName ? `${name}, ${longName}, ${progress}` : `${name}, ${progress}`}
			>
				<CaseThumb info={{category, algorithm: cover}} className={b('category-pic')} />
				<span className={b('category-body')}>
					<span className={b('category-name')}>{name}</span>
					<span className={b('category-long')}>{longName}</span>
					<span className={b('category-progress')} title={progress}>
						<span className={b('bar')}>
							<span className={b('bar-learned')} style={{width: `${(learned / total) * 100}%`}} />
							<span className={b('bar-learning')} style={{width: `${(learning / total) * 100}%`}} />
						</span>
						<span className={b('category-count')}>
							{learned}/{total}
						</span>
					</span>
				</span>
			</Link>
		);
	};

	return (
		<section className={b('section', {learn: true})}>
			{title}
			{puzzles.length > 1 ? (
				<div role="tablist" aria-label={t('trainer.puzzle_type')} className={b('puzzles')}>
					{puzzles.map((p) => (
						<button
							key={p}
							ref={p === puzzle ? pickedRef : undefined}
							type="button"
							role="tab"
							aria-selected={p === puzzle}
							className={b('puzzle', {selected: p === puzzle})}
							onClick={() => pickPuzzle(p)}
						>
							{/* FTO is not in the icon font's event set yet (unofficial-fto). */}
							<span
								className={`cubing-icon ${CUBE_TYPE_PUZZLE[p] === 'fto' ? 'unofficial-fto' : `event-${CUBE_TYPE_PUZZLE[p]}`} ${b('puzzle-icon')}`}
								aria-hidden="true"
							/>
							{p}
						</button>
					))}
				</div>
			) : null}

			{/* Smart Cube mode hides the other puzzles: say where they went. */}
			{mode === 'smart' ? <p className={b('note')}>{t('trainer.catalog.smart_only')}</p> : null}

			<div className={b('categories')}>
				{(cut ? regular.slice(0, PHONE_CARDS) : regular).map(renderCard)}
				{/* Square-1 also has the CSP trace practice, a tool rather than a category. */}
				{puzzle === 'Square-1' && !cut ? (
					<Link className={b('category')} to={CSP_TRACE_PATH}>
						<span className={b('category-pic', {wide: true})}>
							<Sq1Renderer scramble={CSP_CARD_SCRAMBLE} baseWidth={14} />
						</span>
						<span className={b('category-body')}>
							<span className={b('category-name')}>{t('trainer.csp_trace.title')}</span>
							<span className={b('category-long')}>{t('trainer.csp_trace.tile')}</span>
						</span>
					</Link>
				) : null}
			</div>

			{cut ? (
				<button type="button" className={b('all')} onClick={() => setAllOf(puzzle)}>
					{t('trainer.menu.all_categories', {puzzle, count})}
					<CaretDown size={14} weight="bold" />
				</button>
			) : null}

			{large.length > 0 && !cut ? (
				<>
					<h3 className={b('subtitle')}>{t('trainer.catalog.large')}</h3>
					<div className={b('categories', {large: true})}>{large.map(renderCard)}</div>
				</>
			) : null}
		</section>
	);
}
