import { randomBytes } from 'crypto';

// Unguessable, so no user text in the head or the state can match it.
const APP_MARKUP_SLOT = `__zkt_app_markup_${randomBytes(8).toString('hex')}__`;

/** A line of the template that is only a comment: `<!-- ... -->` or `// ...` in an inline script. */
const COMMENT_LINE = /^(?:<!--.*-->|\/\/.*)$/;

/**
 * Drops the template's indentation, blank lines and comment lines around React's markup, never
 * inside it: the text nodes must match what the client renders or hydration fails with #418
 * (/credits, 2026-12-17). Line breaks stay, because the inline scripts rely on them.
 *
 * A full HTML minifier did this before. It parsed and re-minified the page and its state on every
 * request (about 19 ms) to save another 200 bytes after compression.
 */
export function minifyPage(renderPage: (appMarkup: string) => string, appMarkup: string): string {
	const page = renderPage(APP_MARKUP_SLOT)
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line && !COMMENT_LINE.test(line))
		.join('\n');
	return page.replace(APP_MARKUP_SLOT, () => appMarkup);
}
