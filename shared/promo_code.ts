// Promo code text, shared by the redeem page, the Pro page and the server.

/** The codes printed on competition cards: K7QM-3XPA. No 0/O and no 1/I, which read alike on paper. */
export const GIFT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const GIFT_CODE_HALF = 4;

const BARE_GIFT_CODE = new RegExp(`^[${GIFT_CODE_ALPHABET}]{${GIFT_CODE_HALF * 2}}$`);

/** Where a printed QR points. The code survives the sign-up from here (client/util/pending_promo.ts). */
export function redeemPath(code: string): string {
	return `/redeem?code=${encodeURIComponent(code)}`;
}

/**
 * What a typed code can mean, most literal first: the text itself, then the printed
 * form when someone leaves out the dash or types a space instead.
 */
export function promoCodeCandidates(raw: string): string[] {
	const code = raw.trim().toUpperCase();
	if (!code) return [];
	const bare = code.replace(/[\s-]/g, '');
	if (!BARE_GIFT_CODE.test(bare)) return [code];
	const printed = `${bare.slice(0, GIFT_CODE_HALF)}-${bare.slice(GIFT_CODE_HALF)}`;
	return printed === code ? [code] : [code, printed];
}
