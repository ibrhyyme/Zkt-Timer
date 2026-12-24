/**
 * The text blocks a page prints from its translations: headed sections of paragraphs, a list and
 * a table (`rooms.intro_sections`, `trainer.cat_page.text.<category>.sections`). The server body
 * (PageSummary) and the page draw the same component, so a crawler without JavaScript reads what
 * a visitor sees. Pass what `t(key, {returnObjects: true})` gave: a missing key arrives as the key
 * itself and draws nothing.
 *
 * The page that shows it imports InfoSections.scss: this file also runs in node (server, tests).
 */
import React from 'react';
import block from '../../../styles/bem';

const b = block('info-sections');

export interface InfoSection {
	title: string;
	body?: string[];
	list?: string[];
	/** Paragraphs after the list or table. */
	after?: string[];
	table?: {head: string[]; rows: string[][]};
}

interface Props {
	sections: unknown;
}

function paragraphs(texts: string[] | undefined) {
	return (texts || []).map((text) => (
		<p key={text} className={b('text')}>
			{text}
		</p>
	));
}

export default function InfoSections({sections}: Props) {
	if (!Array.isArray(sections) || sections.length === 0) return null;

	return (
		<div className={b()}>
			{(sections as InfoSection[]).map(({title, body, list, after, table}) => (
				<section key={title} className={b('section')}>
					<h2 className={b('title')}>{title}</h2>
					{paragraphs(body)}
					{list?.length ? (
						<ul className={b('list')}>
							{list.map((item) => (
								<li key={item}>{item}</li>
							))}
						</ul>
					) : null}
					{table?.rows?.length ? (
						<table className={b('table')}>
							<thead>
								<tr>
									{(table.head || []).map((cell) => (
										<th key={cell} scope="col">
											{cell}
										</th>
									))}
								</tr>
							</thead>
							<tbody>
								{table.rows.map((row) => (
									<tr key={row[0]}>
										{row.map((cell, i) => (
											<td key={i}>{cell}</td>
										))}
									</tr>
								))}
							</tbody>
						</table>
					) : null}
					{paragraphs(after)}
				</section>
			))}
		</div>
	);
}
