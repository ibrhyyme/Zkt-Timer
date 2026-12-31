import React from 'react';
import ReactDOM from 'react-dom/server';
import {StaticRouter} from 'react-router-dom';
import InfoSections from '../InfoSections';

const html = (sections: unknown) => ReactDOM.renderToStaticMarkup(<InfoSections sections={sections} />);

describe('InfoSections', () => {
	it('prints paragraphs, the list, the table and the closing paragraphs in that order', () => {
		const out = html([
			{
				title: 'Groups',
				body: ['First.', 'Second.'],
				list: ['One', 'Two'],
				table: {head: ['Case', 'Chance'], rows: [['Adj', '8 in 36'], ['Diag', '2 in 36']]},
				after: ['Last.'],
			},
		]);
		const text = out.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
		expect(text).toBe('|Groups|First.|Second.|One|Two|Case|Chance|Adj|8 in 36|Diag|2 in 36|Last.|');
		expect(out).toContain('<h2');
		expect(out.match(/<li/g)).toHaveLength(2);
		expect(out.match(/<tr/g)).toHaveLength(3);
	});

	it('leaves out what a section does not have', () => {
		const out = html([{title: 'Only a title'}, {title: 'With text', body: ['Text.']}]);
		expect(out).not.toMatch(/<ul|<table/);
		expect(out.match(/<h2/g)).toHaveLength(2);
	});

	it('prints a section without a title, h3 titles and the links after the text', () => {
		const out = ReactDOM.renderToStaticMarkup(
			<StaticRouter>
				<InfoSections
					heading="h3"
					sections={[
						{body: ['Opening.'], links: [{to: '/help?lang=tr#smart-cube', label: 'Help'}]},
						{title: 'Titled', body: ['Text.']},
					]}
				/>
			</StaticRouter>
		);
		expect(out).not.toContain('<h2');
		expect(out.match(/<h3/g)).toHaveLength(1);
		expect(out).toContain('<a href="/help?lang=tr#smart-cube">Help</a>');
		expect(out.indexOf('Opening.')).toBeLessThan(out.indexOf('Help'));
	});

	it('draws nothing for a missing translation', () => {
		expect(html('rooms.intro_sections')).toBe('');
		expect(html(undefined)).toBe('');
		expect(html([])).toBe('');
	});
});
