import React from 'react';
import './InfoRows.scss';
import block from '../../../../styles/bem';

const b = block('manage-user-rows');

export interface InfoRow {
	label: string;
	value: React.ReactNode;
	/** Numbers, ids and codes: the mono face. */
	mono?: boolean;
}

interface Props {
	title?: string;
	rows: InfoRow[];
}

/** Label and value rows split by hairlines, the admin user page's one way to list facts. */
export default function InfoRows(props: Props) {
	const {title, rows} = props;

	return (
		<section className={b()}>
			{title ? <h3 className={b('title')}>{title}</h3> : null}
			<dl className={b('list')}>
				{rows.map((row) => (
					<div key={row.label} className={b('row')}>
						<dt className={b('label')}>{row.label}</dt>
						<dd className={b('value', {mono: !!row.mono})}>{row.value ?? '—'}</dd>
					</div>
				))}
			</dl>
		</section>
	);
}
