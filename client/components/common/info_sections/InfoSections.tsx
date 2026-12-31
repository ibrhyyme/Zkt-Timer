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
import {Link} from 'react-router-dom';
import block from '../../../styles/bem';

const b = block('info-sections');

export interface InfoSection {
	/** Left out for text that belongs to the heading above the component. */
	title?: string;
	body?: string[];
	list?: string[];
	/** Paragraphs after the list or table. */
	after?: string[];
	table?: {head: string[]; rows: string[][]};
	/** Pages this section is about. Needs a router around the component. */
	links?: {to: string; label: string}[];
}

interface Props {
	sections: unknown;
	/** The tag of the section titles: h3 under a page part that has its own h2. */
	heading?: 'h2' | 'h3';
}

function paragraphs(texts: string[] | undefined) {
	return (texts || []).map((text) => (
		<p key={text} className={b('text')}>
			{text}
		</p>
	));
}

export default function InfoSections({sections, heading: Heading = 'h2'}: Props) {
	if (!Array.isArray(sections) || sections.length === 0) return null;

	return (
		<div className={b()}>
			{(sections as InfoSection[]).map(({title, body, list, after, table, links}, index) => (
				<section key={title ?? index} className={b('section')}>
					{title ? <Heading className={b('title')}>{title}</Heading> : null}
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
					{links?.length ? (
						<ul className={b('links')}>
							{links.map(({to, label}) => (
								<li key={to}>
									<Link to={to}>{label}</Link>
								</li>
							))}
						</ul>
					) : null}
				</section>
			))}
		</div>
	);
}
