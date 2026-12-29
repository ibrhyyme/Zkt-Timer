// The SelectMenu with a search box over its list, for lists too long to scroll through.
// A popover, not a Radix Select: a text field inside one fights its typeahead and focus
// handling (CubeFilterPicker is a popover for the same reason). The look is FancyDropdown's.

import React, {useId, useRef, useState} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {CaretDown, Check, MagnifyingGlass} from 'phosphor-react';
import {useTranslation} from 'react-i18next';
import type {FancyDropdownGroup, FancyDropdownOption} from '../../timer/header_control/FancyDropdown';
import block from '../../../styles/bem';
import useExclusiveDropdown from '../../../util/hooks/useExclusiveDropdown';
import useIsomorphicLayoutEffect from '../../../util/hooks/useIsomorphicLayoutEffect';
import {useKeyboardInset} from '../../../util/hooks/useKeyboardInset';
import {searchOptionGroups} from './search_options';

const b = block('select-menu');
const menu = block('fancy-dropdown');

const EDGE = 12;

interface Props {
	value: string;
	onChange: (value: string) => void;
	groups: FancyDropdownGroup[];
	triggerLabel: React.ReactNode;
	ariaLabel: string;
	disabled?: boolean;
	className?: string;
	align?: 'start' | 'end';
}

export default function SearchSelect(props: Props) {
	const {value, onChange, groups, triggerLabel, ariaLabel, disabled, className, align = 'start'} = props;
	const [open, setOpen] = useExclusiveDropdown();
	const triggerRef = useRef<HTMLButtonElement>(null);
	// What a keyboard covers of the page, written by the open panel.
	const insetRef = useRef(0);
	// The panel hangs on the trigger, or on the edge of what is still in sight when a phone's
	// keyboard has covered the trigger: the list would go under the keyboard with it.
	const anchorRef = useRef({
		get contextElement() {
			return triggerRef.current;
		},
		getBoundingClientRect() {
			const rect = triggerRef.current.getBoundingClientRect();
			const lowest = window.innerHeight - insetRef.current - EDGE;
			return rect.top <= lowest ? rect : new DOMRect(rect.x, lowest, rect.width, rect.height);
		},
	});

	function choose(next: string) {
		setOpen(false);
		if (next !== value) onChange(next);
	}

	return (
		<Popover.Root open={open} onOpenChange={setOpen}>
			<Popover.Anchor virtualRef={anchorRef} />
			<Popover.Trigger
				ref={triggerRef}
				className={[menu('trigger'), className].filter(Boolean).join(' ')}
				aria-label={ariaLabel}
				aria-haspopup="listbox"
				disabled={disabled}
				data-disabled={disabled ? '' : undefined}
				onKeyDown={(e) => {
					// Opens on an arrow, as every other list does.
					if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
					e.preventDefault();
					setOpen(true);
				}}
			>
				<span className={menu('trigger-label')}>{triggerLabel}</span>
				<span className={menu('trigger-caret')}>
					<CaretDown weight="bold" size={12} />
				</span>
			</Popover.Trigger>
			<Popover.Portal>
				<Panel value={value} groups={groups} ariaLabel={ariaLabel} align={align} insetRef={insetRef} onChoose={choose} />
			</Popover.Portal>
		</Popover.Root>
	);
}

interface PanelProps {
	value: string;
	groups: FancyDropdownGroup[];
	ariaLabel: string;
	align: 'start' | 'end';
	insetRef: React.MutableRefObject<number>;
	onChoose: (value: string) => void;
}

/** Mounted while the menu is open, so every opening starts with the whole list. */
function Panel({value, groups, ariaLabel, align, insetRef, onChoose}: PanelProps) {
	const {t} = useTranslation();
	const id = useId();
	const listRef = useRef<HTMLDivElement>(null);
	const [query, setQuery] = useState('');
	const shown = searchOptionGroups(groups, query);
	const rows = shown.flatMap((group) => group.options).filter((option) => !option.disabled);
	const [active, setActive] = useState<string | null>(value);

	// The popover keeps clear of the visual viewport's edge by itself. The app's keyboard is
	// drawn over the page without that edge moving, so what is left of it is added here.
	const inset = useKeyboardInset();
	insetRef.current = inset;
	const viewport = window.visualViewport;
	const known = viewport ? window.innerHeight - viewport.height - viewport.offsetTop : 0;
	const underKeyboard = Math.max(0, inset - Math.max(0, Math.round(known)));

	const activeRow = () => listRef.current?.querySelector('[data-highlighted]');

	useIsomorphicLayoutEffect(() => {
		// After the popover has its size: the chosen row in the middle of the list.
		const raf = requestAnimationFrame(() => activeRow()?.scrollIntoView({block: 'center'}));
		return () => cancelAnimationFrame(raf);
	}, []);

	function search(next: string) {
		setQuery(next);
		const first = searchOptionGroups(groups, next).flatMap((group) => group.options).find((option) => !option.disabled);
		setActive(first ? first.value : null);
		if (listRef.current) listRef.current.scrollTop = 0;
	}

	function handleKeyDown(e: React.KeyboardEvent) {
		// Enter also ends a word being composed (Japanese, Korean, Chinese).
		if (e.nativeEvent.isComposing) return;
		const at = rows.findIndex((option) => option.value === active);
		if (e.key === 'Enter') {
			e.preventDefault();
			if (at >= 0) onChoose(rows[at].value);
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const next = rows[e.key === 'ArrowDown' ? Math.min(at + 1, rows.length - 1) : Math.max(at - 1, 0)];
			if (!next) return;
			setActive(next.value);
			requestAnimationFrame(() => activeRow()?.scrollIntoView({block: 'nearest'}));
		}
	}

	const optionId = (option: FancyDropdownOption) => `${id}-${option.value}`;

	function renderOption(option: FancyDropdownOption) {
		const selected = option.value === value;
		return (
			<div
				key={option.value}
				id={optionId(option)}
				role="option"
				aria-selected={selected}
				aria-disabled={option.disabled || undefined}
				data-state={selected ? 'checked' : undefined}
				data-highlighted={option.value === active ? '' : undefined}
				className={menu('option', {disabled: option.disabled})}
				// The focus stays in the search box, where the arrow keys are read.
				onMouseDown={(e) => e.preventDefault()}
				onMouseMove={() => !option.disabled && setActive(option.value)}
				onClick={() => !option.disabled && onChoose(option.value)}
			>
				<span className={menu('option-text')}>
					<span className={menu('option-label')}>{option.label}</span>
				</span>
				{selected && (
					<span className={menu('check')}>
						<Check weight="bold" size={14} />
					</span>
				)}
			</div>
		);
	}

	return (
		<Popover.Content
			className={[menu('panel'), b('panel')].join(' ')}
			align={align}
			sideOffset={4}
			collisionPadding={{top: EDGE, right: EDGE, bottom: EDGE + underKeyboard, left: EDGE}}
			aria-label={ariaLabel}
			onKeyDown={handleKeyDown}
			// On a touch screen the keyboard waits for a tap on the box: the list comes first there.
			onOpenAutoFocus={(e) => {
				if (window.matchMedia('(pointer: coarse)').matches) e.preventDefault();
			}}
		>
			<label className={b('search')}>
				<MagnifyingGlass weight="bold" className={b('search-icon')} />
				<input
					type="text"
					role="combobox"
					aria-expanded
					aria-controls={`${id}-list`}
					aria-activedescendant={active === null ? undefined : `${id}-${active}`}
					aria-autocomplete="list"
					autoComplete="off"
					autoCorrect="off"
					spellCheck={false}
					className={b('search-input')}
					value={query}
					placeholder={t('cubes.search_placeholder')}
					aria-label={t('cubes.search_placeholder')}
					onChange={(e) => search(e.target.value)}
				/>
			</label>
			<div ref={listRef} id={`${id}-list`} role="listbox" aria-label={ariaLabel} className={b('list')}>
				{shown.map((group, index) => (
					<div key={group.header ?? index} role="group" aria-label={group.header}>
						{index > 0 && <div className={menu('separator')} />}
						{group.header && <div className={menu('group-label')}>{group.header}</div>}
						{group.options.map(renderOption)}
					</div>
				))}
				{!shown.length && <div className={b('empty')}>{t('messages.no_search_results')}</div>}
			</div>
		</Popover.Content>
	);
}
