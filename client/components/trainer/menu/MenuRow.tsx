/** One line of a menu list: picture or icon, name, a line under it. A link. */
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
}

export default function MenuRow({to, picture, title, detail}: Props) {
	return (
		<Link className={b('row')} to={to}>
			<span className={b('row-pic')}>{picture}</span>
			<span className={b('row-body')}>
				<span className={b('row-title')}>{title}</span>
				<span className={b('row-detail')}>{detail}</span>
			</span>
			<CaretRight className={b('row-go')} size={16} weight="bold" aria-hidden="true" />
		</Link>
	);
}
