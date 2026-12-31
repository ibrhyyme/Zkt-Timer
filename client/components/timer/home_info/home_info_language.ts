import {matchSupportedLanguage} from '../../../../shared/i18n_language';

/**
 * Whether the timer page has the text about the app in this language: under the timer
 * (DefaultTimer) and, with its heading, in the server body (PageSummary). Vietnamese has none.
 */
export function hasHomeInfo(language: string): boolean {
	return matchSupportedLanguage(language) !== 'vi';
}
