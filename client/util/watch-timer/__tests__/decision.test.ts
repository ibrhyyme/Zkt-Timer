import {
	phoneStartFor,
	routeWatchSolve,
	SAME_SOLVE_MS,
	validWatchSolve,
	watchGuide,
	watchLanguage,
	watchReadyHold,
} from '../decision';

const LINKED = { supported: true, paired: true, installed: true, reachable: true };

describe('watchGuide', () => {
	it('walks the setup steps in order before anything else', () => {
		const base = { sessionOn: false, detector: 'waitingScramble' as const };
		expect(watchGuide({ ...base, link: null })).toBeNull();
		expect(watchGuide({ ...base, link: { supported: true, paired: false } })).toBe('not_paired');
		expect(watchGuide({ ...base, link: { supported: true, paired: true, installed: false } })).toBe('install');
		expect(watchGuide({ ...base, link: { ...LINKED, reachable: false } })).toBe('open_app');
		expect(watchGuide({ ...base, link: LINKED })).toBe('connecting');
	});

	it('says the watch keeps timing when a running session drops off the link', () => {
		expect(watchGuide({ link: { ...LINKED, reachable: false }, sessionOn: true, detector: 'ready' })).toBe('away');
	});

	it('keeps following the watch over Bluetooth while its dimmed screen makes it unreachable', () => {
		const dimmed = { ...LINKED, reachable: false, ble: true };
		expect(watchGuide({ link: dimmed, sessionOn: true, detector: 'ready' })).toBe('ready');
		expect(watchGuide({ link: dimmed, sessionOn: true, detector: 'armed' })).toBe('armed');
	});

	it('mirrors the watch detector, and says nothing while a solve runs', () => {
		const on = { link: LINKED, sessionOn: true };
		expect(watchGuide({ ...on, detector: 'waitingScramble' })).toBe('scramble');
		expect(watchGuide({ ...on, detector: 'armed' })).toBe('armed');
		expect(watchGuide({ ...on, detector: 'ready' })).toBe('ready');
		expect(watchGuide({ ...on, detector: 'running' })).toBeNull();
	});
});

describe('routeWatchSolve', () => {
	const solve = { id: 'a-1', ms: 9870, at: 1_000_000 };

	it('ends the phone clock when it runs for the same solve', () => {
		expect(routeWatchSolve(solve, solve.at + 250)).toBe('stop');
		expect(routeWatchSolve(solve, solve.at - SAME_SOLVE_MS + 1)).toBe('stop');
	});

	it('files the solve when the phone clock is idle or belongs to another solve', () => {
		expect(routeWatchSolve(solve, null)).toBe('save');
		expect(routeWatchSolve(solve, solve.at + SAME_SOLVE_MS)).toBe('save');
	});

	it('drops the watch copy of a solve a tap on the phone already ended', () => {
		expect(routeWatchSolve(solve, null, solve.at + 300)).toBe('drop');
		// A later solve is a new one, even right after a tap stop.
		expect(routeWatchSolve(solve, null, solve.at - SAME_SOLVE_MS)).toBe('save');
		// The running clock wins over an older tap stop.
		expect(routeWatchSolve(solve, solve.at + 100, solve.at + 200)).toBe('stop');
	});
});

describe('validWatchSolve', () => {
	it('keeps only a solve with an id, a sane time and a start', () => {
		expect(validWatchSolve({ id: 'a-1', ms: 9870, at: 1 })).toBe(true);
		expect(validWatchSolve(null)).toBe(false);
		expect(validWatchSolve({ id: '', ms: 9870, at: 1 })).toBe(false);
		expect(validWatchSolve({ id: 'a-1', ms: 0, at: 1 })).toBe(false);
		expect(validWatchSolve({ id: 'a-1', ms: 600_000, at: 1 })).toBe(false);
		expect(validWatchSolve({ id: 'a-1', ms: NaN, at: 1 })).toBe(false);
		expect(validWatchSolve({ id: 'a-1', ms: 9870, at: 0 })).toBe(false);
	});
});

describe('phoneStartFor', () => {
	it('backdates the phone start by the age of the lift on the watch, within reason', () => {
		expect(phoneStartFor(180, 10_000)).toBe(9_820);
		expect(phoneStartFor(-5, 10_000)).toBe(10_000);
		expect(phoneStartFor(60_000, 10_000)).toBe(8_000);
		expect(phoneStartFor(undefined, 10_000)).toBe(10_000);
	});
});

describe('watchLanguage', () => {
	it('sends one of the five watch languages, English for any other app language', () => {
		expect(watchLanguage('en')).toBe('en');
		expect(watchLanguage('zh-CN')).toBe('zh');
		// The app ships German, the watch does not: a German user gets English, not Turkish.
		expect(watchLanguage('de')).toBe('en');
		expect(watchLanguage('fil')).toBe('en');
		expect(watchLanguage(undefined)).toBe('tr');
	});
});

describe('watchReadyHold', () => {
	it('keeps the stored value inside 1.0-3.0 on a 0.1 step', () => {
		expect(watchReadyHold(2.3)).toBe(2.3);
		expect(watchReadyHold(0.4)).toBe(1);
		expect(watchReadyHold(9)).toBe(3);
		expect(watchReadyHold(1.5000000002)).toBe(1.5);
	});

	it('falls back to the tested 1.5 when unset or broken', () => {
		expect(watchReadyHold(undefined)).toBe(1.5);
		expect(watchReadyHold(null)).toBe(1.5);
		expect(watchReadyHold('abc')).toBe(1.5);
	});
});
