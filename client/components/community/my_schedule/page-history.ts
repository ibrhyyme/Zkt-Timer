// "Back" inside the competition pages, for a page that may be the first one the
// reader opened: a notification or a shared link leads straight to a person, a
// group or a round, and there is nothing of ours behind it to go back to.

/** Is there no page of the app behind this one? A reload keeps the answer. */
function isFirstPage(history: any): boolean {
	return !history.location.key || !!history.location.state?.firstPage;
}

/** Replace the current entry, keeping what is known about the entry behind it. */
export function replacePage(history: any, path: string): void {
	history.replace(path, isFirstPage(history) ? {firstPage: true} : undefined);
}

/** The page the reader came from, else the page this one belongs to. */
export function goBackOr(history: any, parentPath: string): void {
	if (isFirstPage(history)) replacePage(history, parentPath);
	else history.goBack();
}
