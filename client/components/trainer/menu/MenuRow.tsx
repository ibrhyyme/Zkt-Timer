/** One line of a menu list: picture or icon, name, a line under it, a number at the end. A link. */
import React from 'react';
import type {ReactNode} from 'react';
import {Link} from 'react-router-dom';
import {CaretRight} from 'phosphor-react';
import block from '../../../styles/bem';

const b = block('trainer-menu');

interface Props {
	to: string;
	picture: ReactNode;
	title: string;
	detail: string;
	end?: {label: string; value: string};
}

export default function MenuRow({to, picture, title, detail, end}: Props) {
	return (
		<Link className={b('row')} to={to}>
			<span className={b('row-pic')}>{picture}</span>
			<span className={b('row-body')}>
				<span className={b('row-title')}>{title}</span>
				<span className={b('row-detail')}>{detail}</span>
			</span>
			{end ? (
				<span className={b('row-end')}>
					<span className={b('row-end-label')}>{end.label}</span>
					<span className={b('row-end-value')}>{end.value}</span>
				</span>
			) : null}
			<CaretRight className={b('row-go')} size={16} weight="bold" aria-hidden="true" />
		</Link>
	);
}
