// Which "new feature" tip shows, and when it stays quiet.

import fs from 'fs';
import path from 'path';
import {
	FeatureTip,
	FEATURE_TIPS,
	FEATURE_TIP_LIFETIME_DAYS,
	FEATURE_TIP_MAX_VIEWS,
	FEATURE_TIP_READ_MS,
	emptyFeatureTipState,
	interruptFeatureTip,
	isFeatureTipLive,
	parseFeatureTipState,
	pickFeatureTip,
} from '../feature_tips';

const DAY = 24 * 60 * 60 * 1000;
const tip = (id: string, releasedAt = '2026-11-03'): FeatureTip => ({
	id,
	releasedAt,
	titleKey: `feature_tips.${id}_title`,
	textKey: `feature_tips.${id}`,
	to: '/x',
});
const release = Date.parse('2026-11-03T00:00:00Z');

describe('isFeatureTipLive', () => {
	it('is live from the release day for the lifetime, not before or after', () => {
		const t = tip('a');
		expect(isFeatureTipLive(t, release - 1)).toBe(false);
		expect(isFeatureTipLive(t, release)).toBe(true);
		expect(isFeatureTipLive(t, release + (FEATURE_TIP_LIFETIME_DAYS - 1) * DAY)).toBe(true);
		expect(isFeatureTipLive(t, release + FEATURE_TIP_LIFETIME_DAYS * DAY)).toBe(false);
	});

	it('is never live with an unreadable date', () => {
		expect(isFeatureTipLive(tip('a', 'soon'), release)).toBe(false);
	});
});

describe('pickFeatureTip', () => {
	const now = release + DAY;

	it('picks the first live tip nobody answered', () => {
		expect(pickFeatureTip([tip('a'), tip('b')], emptyFeatureTipState(), now)?.id).toBe('a');
	});

	it('skips a tip that was answered', () => {
		const state = { ...emptyFeatureTipState(), seen: ['a'] };
		expect(pickFeatureTip([tip('a'), tip('b')], state, now)?.id).toBe('b');
	});

	it('stops after the most views without an answer', () => {
		const state = { ...emptyFeatureTipState(), views: { a: FEATURE_TIP_MAX_VIEWS } };
		expect(pickFeatureTip([tip('a')], state, now)).toBeNull();
		const once = { ...emptyFeatureTipState(), views: { a: FEATURE_TIP_MAX_VIEWS - 1 } };
		expect(pickFeatureTip([tip('a')], once, now)?.id).toBe('a');
	});

	it('stays quiet for someone already using the feature', () => {
		expect(pickFeatureTip([tip('a')], emptyFeatureTipState(), now, () => false)).toBeNull();
	});

	it('stays quiet once the tip has expired', () => {
		expect(pickFeatureTip([tip('a')], emptyFeatureTipState(), release + 90 * DAY)).toBeNull();
	});

	it('shows the newest release first, whatever the list order', () => {
		const older = tip('older', '2026-11-03');
		const newer = tip('newer', '2026-11-10');
		const at = Date.parse('2026-11-12T12:00:00Z');
		expect(pickFeatureTip([older, newer], emptyFeatureTipState(), at)?.id).toBe('newer');
		const answered = { ...emptyFeatureTipState(), seen: ['newer'] };
		expect(pickFeatureTip([older, newer], answered, at)?.id).toBe('older');
	});

	it('skips a feature that already existed when the user started', () => {
		const older = tip('older', '2026-11-03');
		const newer = tip('newer', '2026-11-10');
		const at = Date.parse('2026-11-12T12:00:00Z');
		const startedBetween = Date.parse('2026-11-05T09:00:00Z');
		const state = { ...emptyFeatureTipState(), seen: ['newer'] };
		expect(pickFeatureTip([older, newer], state, at, undefined, startedBetween)).toBeNull();
		expect(pickFeatureTip([older, newer], emptyFeatureTipState(), at, undefined, startedBetween)?.id).toBe('newer');
		// Someone who was here before both releases still gets both.
		const startedBefore = Date.parse('2026-10-01T09:00:00Z');
		expect(pickFeatureTip([older, newer], state, at, undefined, startedBefore)?.id).toBe('older');
	});

	it('treats a start on the release day itself as after the release', () => {
		const sameDay = release + 10 * 60 * 60 * 1000;
		expect(pickFeatureTip([tip('a')], emptyFeatureTipState(), release + DAY, undefined, sameDay)).toBeNull();
	});
});

describe('interruptFeatureTip', () => {
	const now = release + DAY;
	const shown = (state: ReturnType<typeof emptyFeatureTipState>) => ({
		...state,
		views: { ...state.views, a: (state.views.a || 0) + 1 },
	});
	const next = (state: ReturnType<typeof emptyFeatureTipState>) => pickFeatureTip([tip('a')], state, now)?.id;

	it('shows a tip again that went before it could be read, one time only', () => {
		const first = interruptFeatureTip(shown(emptyFeatureTipState()), 'a', FEATURE_TIP_READ_MS - 1);
		expect(next(first)).toBe('a');
		const second = interruptFeatureTip(shown(first), 'a', 0);
		expect(next(second)).toBeUndefined();
	});

	it('counts a tip that was up long enough to read', () => {
		expect(next(interruptFeatureTip(shown(emptyFeatureTipState()), 'a', FEATURE_TIP_READ_MS))).toBeUndefined();
	});

	it('leaves the other tips alone', () => {
		const state = { ...shown(emptyFeatureTipState()), seen: ['c'], interrupted: ['b'] };
		expect(interruptFeatureTip(state, 'a', 0)).toEqual({ seen: ['c'], views: { a: 0 }, interrupted: ['b', 'a'] });
	});
});

describe('parseFeatureTipState', () => {
	it('reads what it wrote', () => {
		const state = { seen: ['a'], views: { a: 2 }, interrupted: ['b'] };
		expect(parseFeatureTipState(JSON.stringify(state))).toEqual(state);
	});

	it('starts over on anything unreadable', () => {
		expect(parseFeatureTipState(null)).toEqual(emptyFeatureTipState());
		expect(parseFeatureTipState('{nope')).toEqual(emptyFeatureTipState());
		expect(parseFeatureTipState(JSON.stringify({ seen: [1, 'a'], views: { a: 'x', b: 1 } }))).toEqual({
			seen: ['a'],
			views: { b: 1 },
			interrupted: [],
		});
	});

	it('reads a record from before second showings', () => {
		expect(parseFeatureTipState('{"seen":["a"],"views":{"b":1}}')).toEqual({
			seen: ['a'],
			views: { b: 1 },
			interrupted: [],
		});
	});
});

describe('registered tips', () => {
	it('have unique ids and readable release days', () => {
		expect(new Set(FEATURE_TIPS.map((t) => t.id)).size).toBe(FEATURE_TIPS.length);
		for (const t of FEATURE_TIPS) expect(Number.isFinite(Date.parse(`${t.releasedAt}T00:00:00Z`))).toBe(true);
	});

	it.each(['tr', 'en', 'es', 'ru', 'zh'])('have their sentence and buttons in %s', (lang) => {
		const file = path.join(__dirname, '../../../i18n/locales', lang, 'translation.json');
		const json = JSON.parse(fs.readFileSync(file, 'utf8'));
		const read = (key: string) => key.split('.').reduce((o: any, k) => o?.[k], json);
		const tipKeys = FEATURE_TIPS.flatMap((t) => [t.titleKey, t.textKey]);
		for (const key of ['feature_tips.new', 'feature_tips.look', ...tipKeys]) {
			expect(typeof read(key)).toBe('string');
			expect(read(key).trim()).not.toBe('');
		}
		expect(typeof json.appearance.preset_bg_own).toBe('string');
	});
});
