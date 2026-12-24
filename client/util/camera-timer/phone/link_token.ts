/** The one-shot pairing token of /camera-link#<token>, the address in the Kamera Timer's QR. */
const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;

export function readLinkToken(): string | null {
	if (typeof window === 'undefined') return null;
	const token = window.location.hash.slice(1);
	return TOKEN_RE.test(token) ? token : null;
}

/**
 * Tells when another QR is opened in the tab that already holds the page: only the part after
 * the # changes then, so the browser does not load the page again. Returns the way to stop.
 */
export function onNewLinkToken(callback: (token: string) => void): () => void {
	const read = () => {
		const token = readLinkToken();
		if (token) callback(token);
	};
	window.addEventListener('hashchange', read);
	return () => window.removeEventListener('hashchange', read);
}
