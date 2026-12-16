import {gql} from '@apollo/client';

export const REDEEM_PROMO = gql`
	mutation RedeemPromo($code: String!) {
		redeemPromoCode(code: $code) {
			success
			membership_type
			expires_at
		}
	}
`;

// Longest first: `already_used` is also the start of `already_used_gift`.
const ERROR_KEYS: [string, string][] = [
	['too_many_attempts', 'error_rate_limited'],
	['already_used_gift', 'error_used_gift'],
	['already_used', 'error_used'],
	['already_longer', 'error_longer'],
	['max_uses', 'error_max_uses'],
];

/** The message for a refused code (errors of redeemPromoCode, PromoCode.resolver.ts). */
export function promoErrorKey(e: any): string {
	const msg = String(e?.message ?? '');
	const hit = ERROR_KEYS.find(([code]) => msg.includes(code));
	return `pro_page.promo.${hit ? hit[1] : 'error_invalid'}`;
}
