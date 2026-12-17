import { minifyPage } from '../minify_page';

const shell = (app: string) => `<html>\n\t<body>\n\t\t<div id="app">${app}</div>\n\t</body>\n</html>`;

describe('minifyPage', () => {
	it('leaves React markup byte for byte, so its text nodes still hydrate', () => {
		// What /credits renders for `<span> — {item.user}</span>`.
		const markup = '<span class="u"> — <!-- -->kash</span><p>a <!-- -->b</p>';
		expect(minifyPage(shell, markup)).toContain(`<div id="app">${markup}</div>`);
	});

	it('still minifies the shell around it', () => {
		expect(minifyPage(shell, '<p>x</p>')).toBe('<html><body><div id="app"><p>x</p></div></body></html>');
	});

	it('takes markup with $ patterns literally', () => {
		expect(minifyPage(shell, "<p>$& $' $1</p>")).toContain("<p>$& $' $1</p>");
	});
});
