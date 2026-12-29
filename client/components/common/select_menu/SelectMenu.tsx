// A plain list of values as the shared menu, where a native <select> would otherwise sit.
// The browser draws a native list itself, so it can never match the rest of the app.

import React from 'react';
import FancyDropdown, {FancyDropdownGroup, FancyDropdownOption} from '../../timer/header_control/FancyDropdown';
import SearchSelect from './SearchSelect';
import block from '../../../styles/bem';
import './SelectMenu.scss';

const b = block('select-menu');

interface Props {
	value: string | number | null | undefined;
	onChange: (value: string) => void;
	options?: FancyDropdownOption[];
	/** In place of options: the list in headed sections. */
	groups?: FancyDropdownGroup[];
	/** The list has no text of its own to name it, so a screen reader needs this. */
	ariaLabel: string;
	/** Shown when the value matches no option. */
	placeholder?: string;
	disabled?: boolean;
	/** Fills its column, as a select in a form does. */
	fullWidth?: boolean;
	className?: string;
	align?: 'start' | 'end';
	/** A search box over the list, for one too long to scroll through (every country). */
	searchable?: boolean;
}

export default function SelectMenu(props: Props) {
	const {value, onChange, options, groups, ariaLabel, placeholder, disabled, fullWidth, className, align, searchable} = props;

	const current = value === null || value === undefined ? '' : String(value);
	const selected = (options || groups?.flatMap((group) => group.options) || []).find((option) => option.value === current);

	const triggerLabel = selected ? selected.label : placeholder ?? current;
	const triggerClassName = [b({full: fullWidth}), className].filter(Boolean).join(' ');

	if (searchable) {
		return (
			<SearchSelect
				value={current}
				onChange={onChange}
				groups={groups || [{options: options || []}]}
				triggerLabel={triggerLabel}
				ariaLabel={ariaLabel}
				disabled={disabled}
				align={align}
				className={triggerClassName}
			/>
		);
	}

	return (
		<FancyDropdown
			value={current}
			onValueChange={onChange}
			options={options}
			groups={groups}
			triggerLabel={triggerLabel}
			ariaLabel={ariaLabel}
			disabled={disabled}
			align={align}
			className={triggerClassName}
		/>
	);
}
