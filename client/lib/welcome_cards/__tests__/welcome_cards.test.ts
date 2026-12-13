// Which welcome card a signed-out visitor sees after a solve.

import fs from 'fs';
import path from 'path';
import { WELCOME_CARDS, parseWelcomeCardsSeen, pickWelcomeCard } from '../welcome_cards';

const web = { native: false, appStripShown: false };
const pick = (count: number, seen: string[] = [], ctx = web) => pickWelcomeCard(WELCOME_CARDS, count, seen, ctx)?.id ?? null;

describe('pickWelcomeCard', () => {
	it('says nothing before the first solve', () => {
		expect(pick(0)).toBeNull();
	});

	it('shows each stage at its solve count', () => {
		expect(pick(1)).toBe('saved_here');
		expect(pick(5)).toBe('trainer');
		expect(pick(20)).toBe('app');
	});

	it('shows a card once', () => {
		expect(pick(1, ['saved_here'])).toBeNull();
		expect(pick(3, ['saved_here'])).toBeNull();
	});

	it('catches up on a stage missed in between, but only the latest one', () => {
		// The 5th solve fell in a load where a feature tip had the screen.
		expect(pick(7, ['saved_here'])).toBe('trainer');
		// A visitor from before the cards shipped skips the earlier ones.
		expect(pick(30)).toBe('app');
		expect(pick(30, ['app'])).toBeNull();
	});

	it('never shows the app card inside the app', () => {
		const native = { native: true, appStripShown: false };
		expect(pick(20, [], native)).toBe('trainer');
		expect(pick(20, ['trainer'], native)).toBeNull();
	});

	it('leaves the app to the Play strip when that strip is up', () => {
		expect(pick(20, ['trainer'], { native: false, appStripShown: true })).toBeNull();
	});
});

describe('parseWelcomeCardsSeen', () => {
	it('reads a list and drops anything else', () => {
		expect(parseWelcomeCardsSeen('["a", 3, "b"]')).toEqual(['a', 'b']);
		expect(parseWelcomeCardsSeen('{')).toEqual([]);
		expect(parseWelcomeCardsSeen(null)).toEqual([]);
		expect(parseWelcomeCardsSeen('{"a":1}')).toEqual([]);
	});
});

describe('registered cards', () => {
	it('have unique ids and rising solve counts', () => {
		expect(new Set(WELCOME_CARDS.map((c) => c.id)).size).toBe(WELCOME_CARDS.length);
		for (let i = 1; i < WELCOME_CARDS.length; i++) {
			expect(WELCOME_CARDS[i].atSolves).toBeGreaterThan(WELCOME_CARDS[i - 1].atSolves);
		}
	});

	it.each(['tr', 'en', 'es', 'ru', 'zh'])('have their text in %s', (lang) => {
		const file = path.join(__dirname, '../../../i18n/locales', lang, 'translation.json');
		const json = JSON.parse(fs.readFileSync(file, 'utf8'));
		const read = (key: string) => key.split('.').reduce((o: any, k) => o?.[k], json);
		const keys = WELCOME_CARDS.flatMap((c) => [c.titleKey, c.textKey]);
		for (const key of [...keys, 'nav.signup', 'feature_tips.look']) {
			expect(typeof read(key)).toBe('string');
			expect(read(key).trim()).not.toBe('');
		}
	});
});
