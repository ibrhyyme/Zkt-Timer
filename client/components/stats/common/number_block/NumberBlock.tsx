import React, { ReactNode } from 'react';
import './NumberBlock.scss';
import block from '../../../../styles/bem';
import CSS from 'csstype';
import StatModule from '../stat_module/StatModule';
import { useMe } from '../../../../util/hooks/useMe';
import { isNotPro } from '../../../../util/pro';
import { useTranslation } from 'react-i18next';
import { formatInteger } from '../../../../util/locale_format';

const b = block('number-block');

/**
 * Icon colour for a stat with nothing to highlight. Only the icon takes it: the value
 * itself is drawn in the theme's text colour, because grey values read as disabled
 * (the faded-text rule) and grey on the module background had poor contrast.
 */
export const NEUTRAL_STAT_COLOR = '#6D7D90';

interface Props {
	icon: React.ReactElement;
	title: string;
	color: string;
	value: string | number;
	darkIcon?: boolean;
	rowSpan?: number;
	vertical?: boolean;
	colSpan?: number;
	noPadding?: boolean;
	small?: boolean;
	style?: CSS.Properties;
	proOnly?: boolean;
	center?: boolean;
	large?: boolean;
	children?: ReactNode;
	onClick?: () => void;
}

export default function NumberBlock(props: Props) {
	const me = useMe();

	const {
		icon,
		color,
		title,
		onClick,
		large,
		noPadding,
		darkIcon,
		vertical,
		center,
		proOnly,
		children,
		small,
		rowSpan,
		colSpan,
	} = props;

	const { i18n } = useTranslation();

	let displayValue: string;
	if (typeof props.value === 'number') {
		// Counts are grouped in the app's language: "12.450" in Turkish, "12,450" in English
		displayValue = formatInteger(props.value, i18n.language);
	} else {
		displayValue = props.value;
	}

	const style: CSS.Properties = {
		color: color === NEUTRAL_STAT_COLOR ? 'rgb(var(--text-color))' : color,
		...props.style,
	};
	if (rowSpan) {
		style.gridRow = `span ${rowSpan}`;
	}
	if (colSpan) {
		style.gridColumn = `span ${colSpan}`;
	}

	const isProGated = proOnly && isNotPro(me);
	if (isProGated) {
		displayValue = '-';
	}

	return (
		<StatModule className={b({ center, vertical, noPadding, large, small, button: !!onClick })} style={style}>
			<div className={b('body')}>
				<button className={b('value', { clickable: !!onClick })} onClick={onClick}>
					<div className={b('header')}>
						<div className={b('icon', { darkIcon })} style={{ backgroundColor: color }}>
							{icon}
						</div>
						<p>{title}</p>
					</div>
					<span>{displayValue}</span>
				</button>
			</div>
			{children}
		</StatModule>
	);
}
