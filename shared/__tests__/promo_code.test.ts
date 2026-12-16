import {promoCodeCandidates, redeemPath} from '../promo_code';

describe('promoCodeCandidates', () => {
	it('reads a printed code however it is typed', () => {
		for (const typed of ['K7QM-3XPA', ' k7qm-3xpa ']) expect(promoCodeCandidates(typed)).toEqual(['K7QM-3XPA']);
		for (const typed of ['k7qm3xpa', 'K7QM 3XPA']) expect(promoCodeCandidates(typed)).toContain('K7QM-3XPA');
	});

	it('leaves hand-made codes alone', () => {
		expect(promoCodeCandidates('zkt2026')).toEqual(['ZKT2026']);
		// Eight letters of the printed alphabet: the literal code is still tried first.
		expect(promoCodeCandidates('SUMMERXX')[0]).toBe('SUMMERXX');
		expect(promoCodeCandidates('  ')).toEqual([]);
	});

	it('builds the address behind the QR', () => {
		expect(redeemPath('K7QM-3XPA')).toBe('/redeem?code=K7QM-3XPA');
	});
});
