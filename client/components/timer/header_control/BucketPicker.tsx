import React, { useEffect, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { useTranslation } from 'react-i18next';
import { CaretDown, Check, MagnifyingGlass } from 'phosphor-react';
import { CUBE_TYPE_GROUPS } from '../../common/cube_picker/CubePicker';
import { COLOR_OPTIONS } from './SubsetPicker';
import { BucketChoice, limitCubeGroups, searchBuckets } from './bucket_search';
import { getSubsetsForCube, ScrambleSubset } from '../../../util/cubes/scramble_subsets';
import { getCubeTypeInfoById, getCubeTypeName } from '../../../util/cubes/util';
import { TopColorFace } from '../../../util/scramble_transform';
import { resourceUri } from '../../../util/storage';
import useExclusiveDropdown from '../../../util/hooks/useExclusiveDropdown';
import { puzzleOfBucket } from '../../../../shared/cube_puzzle';
import { shortcutsBlocked } from '../helpers/hotkeys';
import { timerOwnsSpaceKey } from '../helpers/space_target';
import block from '../../../styles/bem';
import './FancyDropdown.scss';
import './BucketPicker.scss';

const b = block('bucket-picker');
const trigger = block('fancy-dropdown');

interface Props {
	/** null while no cube is selected (the "All" view of Solves and Stats). */
	cubeType: string | null;
	subset?: string | null;
	/** Always the finished choice, cube and scramble type together. */
	onChange: (cubeType: string, subset: string | null) => void;
	/** What the page can show, in the list and in the search. Left out: every cube, every scramble type. */
	cubeTypes?: string[];
	subsetsOf?: (cubeType: string) => ScrambleSubset[];
	/** Trigger text while no cube is selected. */
	emptyLabel?: string;
	/** Replaces the header button's look (the Stats filter chips). */
	triggerClassName?: string;
	topColor?: TopColorFace;
	/** Only for the scramble types that have a top colour (3x3 CFOP's PLL, OLL and cross solved). */
	onTopColorChange?: (face: TopColorFace) => void;
}

function PuzzleIcon({ puzzle }: { puzzle: string | null }) {
	if (!puzzle) return <span className={b('icon')} />;
	const icon = puzzle === 'fto' ? 'unofficial-fto' : `event-${puzzle}`;
	return <span className={`${b('icon')} cubing-icon ${icon}`} aria-hidden="true" />;
}

function WcaLogo({ height }: { height: number }) {
	return <img src={resourceUri('/images/logos/wca_logo.svg')} alt="WCA" style={{ height, display: 'block' }} />;
}

/**
 * Cube and scramble type in one panel: the timer header, Sessions, Solves, Stats and import review
 * (computer only; a phone keeps the two small menus, because a panel this wide would cover the
 * timer). A click on a cube only shows its scramble types: the page changes when one of them is
 * picked, so looking around changes nothing (İbrahim, 2026-12-31). A cube without scramble types
 * is applied at once.
 */
export default function BucketPicker(props: Props) {
	const { cubeType, subset, onChange, cubeTypes, subsetsOf = getSubsetsForCube, topColor, onTopColorChange } = props;
	const { t } = useTranslation();
	const [open, setOpen] = useExclusiveDropdown();
	const [query, setQuery] = useState('');
	/** The cube whose scramble types are on show. null: the selected one. */
	const [viewed, setViewed] = useState<string | null>(null);
	const panelRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!open) {
			setQuery('');
			setViewed(null);
			return;
		}
		const close = () => setOpen(false);
		window.addEventListener('timerInteractionStart', close);
		return () => window.removeEventListener('timerInteractionStart', close);
	}, [open]);

	// Alt+2 pressed on a row can take that row away, and the focus with it, out of the panel.
	useEffect(() => {
		setViewed(null);
		if (open && document.activeElement === document.body) panelRef.current?.focus();
	}, [cubeType]);

	const text = (label: string) => (label.includes('.') ? t(label) : label);
	const groups = cubeTypes
		? limitCubeGroups(CUBE_TYPE_GROUPS, cubeTypes.filter((type) => getCubeTypeInfoById(type)))
		: CUBE_TYPE_GROUPS;
	// An id without a cube behind it (a deleted custom type, an old link) is shown as it is.
	const cubeName = getCubeTypeInfoById(cubeType) ? getCubeTypeName(cubeType) : cubeType;
	const choosable = cubeType ? subsetsOf(cubeType).filter((s) => !s.isHeader) : [];
	const current = choosable.find((s) => s.id === (subset ?? '')) ?? choosable[0];
	const shown = viewed ?? cubeType;
	const shownSubsets = shown ? subsetsOf(shown) : [];

	function allChoices(): BucketChoice[] {
		return groups.flatMap((group) => group.types).flatMap((type) => {
			const name = getCubeTypeName(type);
			const list = subsetsOf(type).filter((s) => !s.isHeader);
			if (!list.length) return [{ cubeType: type, cubeName: name, subset: null, label: name }];
			return list.map((s) => ({ cubeType: type, cubeName: name, subset: s.id, label: text(s.label) }));
		});
	}
	const searching = !!query.trim();
	const hits = searching ? searchBuckets(allChoices(), query) : [];

	function pickCube(type: string) {
		if (subsetsOf(type).length) setViewed(type);
		else pickSubset(type, null);
	}

	// '' is a cube's plain random state and is stored as null, the way SubsetPicker reports it.
	function pickSubset(type: string, id: string | null) {
		setOpen(false);
		if (type !== cubeType || (id ?? '') !== (subset ?? '')) onChange(type, id || null);
	}

	function handleKeyDown(e: React.KeyboardEvent) {
		// The timer and the page listen on window: from a row, "2" gave the last solve a +2 and
		// Backspace deleted it. Only Escape and the Alt shortcuts (Alt+2 is 2x2) leave the panel,
		// without the one that deletes the last solve (Alt+Z, which a Mac reports as Ω).
		const altShortcut = e.altKey && !e.ctrlKey && (e.key === 'Alt' || /^[^zΩ]$/i.test(e.key));
		if (e.key !== 'Escape' && !altShortcut) e.stopPropagation();
		// Enter also ends a word being composed (Japanese, Korean, Chinese).
		if (e.nativeEvent.isComposing) return;

		const inSearch = (e.target as HTMLElement).tagName === 'INPUT';
		// The Space that opened the panel, still held down.
		if (inSearch && e.key === ' ' && !query) e.preventDefault();
		const typed = e.key === 'Backspace' || (e.key.length === 1 && e.key !== ' ');
		if (!inSearch && typed && !e.altKey && !e.ctrlKey && !e.metaKey) {
			// The browser writes the key into the box that has the focus by now.
			panelRef.current?.querySelector('input')?.focus();
			return;
		}
		if (e.key === 'Enter' && inSearch && hits.length) {
			e.preventDefault();
			pickSubset(hits[0].cubeType, hits[0].subset);
			return;
		}
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
		const rows = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
		if (!rows.length) return;
		e.preventDefault();
		const from = rows.indexOf(document.activeElement as HTMLElement);
		const to = from + (e.key === 'ArrowDown' ? 1 : -1);
		if (to >= 0) rows[Math.min(to, rows.length - 1)].focus();
		else panelRef.current?.querySelector('input')?.focus();
	}

	function renderSubset(s: ScrambleSubset) {
		const selected = shown === cubeType && s.id === current?.id;
		return (
			<button
				key={s.id || 'default'}
				type="button"
				role="menuitemradio"
				aria-checked={selected}
				className={b('row', { selected })}
				title={text(s.label)}
				onClick={() => pickSubset(shown, s.id)}
			>
				{shown === 'wca' && <PuzzleIcon puzzle={s.id} />}
				<span className={b('row-label')}>{text(s.label)}</span>
				{selected && <Check weight="bold" size={14} />}
			</button>
		);
	}

	// Rows under their own headers; the list usually starts without one.
	const blocks: { header: string; rows: ScrambleSubset[] }[] = [];
	shownSubsets.forEach((s) => {
		if (s.isHeader) blocks.push({ header: text(s.label), rows: [] });
		else {
			if (!blocks.length) blocks.push({ header: t('cube_picker.subset_label'), rows: [] });
			blocks[blocks.length - 1].rows.push(s);
		}
	});

	return (
		// Modal: a tap that closes the panel must not also start the timer under it.
		<Popover.Root open={open} onOpenChange={setOpen} modal>
			<Popover.Trigger asChild>
				<button
					type="button"
					// Nothing solved yet: there is no list to open
					disabled={!groups.length}
					data-disabled={groups.length ? undefined : ''}
					className={props.triggerClassName ?? `${trigger('trigger')} ${b('trigger')}`}
					// The timer takes a Space that a control has not (spaceOwnedByControl). A running solve or
					// inspection keeps it, even with the focus still here.
					onKeyDown={(e) => {
						if (e.key !== ' ' || shortcutsBlocked()) return;
						e.preventDefault();
						setOpen(true);
					}}
					aria-label={[cubeName, current && text(current.label)].filter(Boolean).join(', ') || t('stats.select_cube')}
				>
					{cubeType === 'wca' ? (
						<WcaLogo height={18} />
					) : cubeType ? (
						<span className={b('trigger-cube', { alone: !current })}>
							{cubeName}
							{current && ' ·'}
						</span>
					) : (
						props.emptyLabel && <span className={trigger('trigger-label')}>{props.emptyLabel}</span>
					)}
					{current && <span className={trigger('trigger-label')}>{text(current.label)}</span>}
					<span className={trigger('trigger-caret')}>
						<CaretDown weight="bold" size={12} />
					</span>
				</button>
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Content
					ref={panelRef}
					className={b('panel')}
					align="start"
					sideOffset={4}
					collisionPadding={12}
					onKeyDown={handleKeyDown}
					// A tablet would raise its keyboard over the panel, so there the panel itself takes the focus.
					onOpenAutoFocus={(e) => {
						if (!window.matchMedia('(pointer: coarse)').matches) return;
						e.preventDefault();
						panelRef.current?.focus();
					}}
					// See FancyDropdown: focus back on the trigger would make the next Space reopen it.
					onCloseAutoFocus={(e) => {
						if (timerOwnsSpaceKey()) e.preventDefault();
					}}
				>
					<label className={b('search')}>
						<MagnifyingGlass size={16} />
						<input
							value={query}
							placeholder={t('cubes.search_placeholder')}
							aria-label={t('cubes.search_placeholder')}
							onChange={(e) => setQuery(e.target.value)}
						/>
					</label>

					{searching ? (
						<div className={b('results')} role="menu">
							{hits.map((hit, i) => (
								<button
									key={`${hit.cubeType}::${hit.subset}`}
									type="button"
									role="menuitemradio"
									aria-checked={false}
									className={b('row', { first: i === 0 })}
									onClick={() => pickSubset(hit.cubeType, hit.subset)}
								>
									<PuzzleIcon puzzle={puzzleOfBucket(hit.cubeType, hit.subset)} />
									<span className={b('row-label')}>{hit.label}</span>
									{hit.subset !== null && <span className={b('row-cube')}>{hit.cubeName}</span>}
								</button>
							))}
							{!hits.length && <div className={b('empty')}>{t('settings.search_no_results')}</div>}
						</div>
					) : (
						<div className={b('columns')}>
							<div className={b('cubes')} role="menu" aria-label={t('stats.select_cube')}>
								{groups.map((group, i) => (
									<React.Fragment key={group.types[0]}>
										{i > 0 && <div className={b('separator')} />}
										{group.header && <div className={b('group-label')}>{text(group.header)}</div>}
										{group.types.map((type) => (
											<button
												key={type}
												type="button"
												role="menuitemradio"
												aria-checked={type === shown}
												className={b('row', { cube: true, current: type === shown })}
												onClick={() => pickCube(type)}
											>
												{type === 'wca' ? (
													<span className={b('icon')}>
														<WcaLogo height={16} />
													</span>
												) : (
													<PuzzleIcon puzzle={puzzleOfBucket(type)} />
												)}
												<span className={b('row-label')}>{getCubeTypeName(type)}</span>
												{type === 'wca' && <span className={b('badge')}>{t('cube_picker.wca_badge')}</span>}
											</button>
										))}
									</React.Fragment>
								))}
							</div>
							<div className={b('subsets')}>
								<div role="menu" aria-label={t('cube_picker.subset_label')}>
									{blocks.map((blk) => (
										<React.Fragment key={blk.header}>
											<div className={b('group-label')}>{blk.header}</div>
											<div className={b('grid')}>{blk.rows.map(renderSubset)}</div>
										</React.Fragment>
									))}
								</div>
								{onTopColorChange && shown === cubeType && (
									<div className={b('colors')}>
										<span className={b('colors-label')}>{t('scramble_subsets.top_color')}</span>
										{COLOR_OPTIONS.map(({ face, labelKey, color }) => (
											<button
												key={face}
												type="button"
												className={b('color', { selected: face === topColor })}
												style={{ background: color }}
												aria-pressed={face === topColor}
												aria-label={t(`trainer.${labelKey}`)}
												title={t(`trainer.${labelKey}`)}
												onClick={() => onTopColorChange(face)}
											/>
										))}
									</div>
								)}
							</div>
						</div>
					)}
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	);
}
