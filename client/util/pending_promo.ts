// A promo code scanned before signing in. WCA and ZKT sign-in and every first sign-up
// land on /timer whatever address they started from, so the code waits on the device and
// useRedeemReturn brings its owner back to it.

const KEY = 'zkt_pending_promo';
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** A code out of an address or storage: short plain text, or nothing. */
export function cleanPromoCode(raw: unknown): string | null {
	const code = typeof raw === 'string' ? raw.trim() : '';
	return /^[\w -]{1,40}$/.test(code) ? code : null;
}

export function promoCodeFromSearch(search: string): string | null {
	return cleanPromoCode(new URLSearchParams(search).get('code'));
}

export function savePendingPromo(raw: string): void {
	const code = cleanPromoCode(raw);
	if (!code) return;
	try {
		localStorage.setItem(KEY, JSON.stringify({code, savedAt: Date.now()}));
	} catch {
		// Storage off: the code is still on the card.
	}
}

export function readPendingPromo(now: number = Date.now()): string | null {
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
		if (!saved || !(now - saved.savedAt < TTL_MS)) return null;
		return cleanPromoCode(saved.code);
	} catch {
		return null;
	}
}

export function clearPendingPromo(): void {
	try {
		localStorage.removeItem(KEY);
	} catch {
		// Nothing was stored either.
	}
}
