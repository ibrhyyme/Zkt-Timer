import { minifyPage } from '../minify_page';

const shell = (app: string) => `<html>\n\t<body>\n\t\t<div id="app">${app}</div>\n\t</body>\n</html>`;

describe('minifyPage', () => {
	it('leaves React markup byte for byte, so its text nodes still hydrate', () => {
		// What /credits renders for `<span> — {item.user}</span>`.
		const markup = '<span class="u"> — <!-- -->kash</span><p>a <!-- -->b</p>';
		expect(minifyPage(shell, markup)).toContain(`<div id="app">${markup}</div>`);
	});

	it('drops indentation, blank lines and comment lines from the shell', () => {
		const page = (app: string) =>
			`\n\t<html>\n\t\t<!-- note -->\n\n\t\t<div id="app">${app}</div>\n\t\t<script>\n\t\t\t// note\n\t\t\tlet a = 1\n\t\t\tlet b = 'http://x'\n\t\t</script>\n\t</html>\n`;
		expect(minifyPage(page, '<p>x</p>')).toBe(
			`<html>\n<div id="app"><p>x</p></div>\n<script>\nlet a = 1\nlet b = 'http://x'\n</script>\n</html>`
		);
	});

	it('leaves a one-line state alone', () => {
		const state = '{"bio":"  two  spaces <!-- x --> // y"}';
		expect(minifyPage((app) => `<p>${app}</p>\n\t\twindow.__STORE__ = ${state};`, '')).toContain(`= ${state};`);
	});

	it('takes markup with $ patterns literally', () => {
		expect(minifyPage(shell, "<p>$& $' $1</p>")).toContain("<p>$& $' $1</p>");
	});
});
