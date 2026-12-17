import { randomBytes } from 'crypto';
import { minify } from 'html-minifier';

// Unguessable, so no user text in the head or the state can match it.
const APP_MARKUP_SLOT = `__zkt_app_markup_${randomBytes(8).toString('hex')}__`;

/**
 * Minifies the page around React's markup, never the markup itself. collapseWhitespace moves the
 * spaces next to React's `<!-- -->` text separators (`a <!-- -->b` becomes `a<!-- --> b`), so the
 * text nodes no longer match what the client renders and hydration fails with #418 (/credits,
 * 2026-12-17). renderToString emits no formatting whitespace, so there is nothing to collapse.
 */
export function minifyPage(renderPage: (appMarkup: string) => string, appMarkup: string): string {
	const page = minify(renderPage(APP_MARKUP_SLOT), { collapseWhitespace: true, minifyJS: true, minifyCSS: false });
	return page.replace(APP_MARKUP_SLOT, () => appMarkup);
}
