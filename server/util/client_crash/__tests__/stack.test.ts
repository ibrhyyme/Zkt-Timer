import {
	crashFingerprint,
	describeUserAgent,
	normalizeMessage,
	parseStack,
	sanitizeCrashReport,
	topFrameKey,
} from '../stack';

const CHROME_STACK = `TypeError: Cannot read properties of undefined (reading 'time')
    at Xe (https://zktimer.app/dist/app.min.js?v=abc123:1:48213)
    at async Object.run (https://zktimer.app/dist/app.min.js?v=abc123:2:100)
    at https://zktimer.app/dist/app.min.js?v=abc123:3:7`;

const SAFARI_STACK = `Xe@capacitor://localhost/dist/app.min.js?v=abc:1:48213
forEach@[native code]
@capacitor://localhost/dist/app.min.js?v=abc:4:9`;

describe('parseStack', () => {
	test('reads V8 frames, with and without a function, dropping async', () => {
		expect(parseStack(CHROME_STACK)).toEqual([
			{fn: 'Xe', file: 'https://zktimer.app/dist/app.min.js?v=abc123', line: 1, column: 48213},
			{fn: 'Object.run', file: 'https://zktimer.app/dist/app.min.js?v=abc123', line: 2, column: 100},
			{fn: null, file: 'https://zktimer.app/dist/app.min.js?v=abc123', line: 3, column: 7},
		]);
	});

	test('reads Safari / Firefox frames and skips native code', () => {
		expect(parseStack(SAFARI_STACK)).toEqual([
			{fn: 'Xe', file: 'capacitor://localhost/dist/app.min.js?v=abc', line: 1, column: 48213},
			{fn: null, file: 'capacitor://localhost/dist/app.min.js?v=abc', line: 4, column: 9},
		]);
	});

	test('empty input gives no frames', () => {
		expect(parseStack('')).toEqual([]);
	});
});

describe('sanitizeCrashReport', () => {
	const base = {kind: 'boundary', message: 'boom', stack: CHROME_STACK, platform: 'web'};

	test('keeps a valid report and strips the query from the path', () => {
		const r = sanitizeCrashReport({...base, path: '/timer?code=secret', count_crash: true, count_session: true});
		expect(r).toMatchObject({kind: 'boundary', path: '/timer', countCrash: true, countSession: true, platform: 'web'});
	});

	test('only a boundary report can count a crashed session', () => {
		expect(sanitizeCrashReport({...base, kind: 'error', count_crash: true})?.countCrash).toBe(false);
	});

	test('rejects unknown kinds, empty reports and noise', () => {
		expect(sanitizeCrashReport({...base, kind: 'other'})).toBeNull();
		expect(sanitizeCrashReport({kind: 'error', message: '', stack: ''})).toBeNull();
		expect(sanitizeCrashReport({kind: 'error', message: 'Script error.', stack: ''})).toBeNull();
		expect(sanitizeCrashReport({kind: 'error', message: 'ResizeObserver loop limit exceeded'})).toBeNull();
		expect(
			sanitizeCrashReport({kind: 'error', message: 'x', stack: 'at f (chrome-extension://abc/content.js:1:2)'})
		).toBeNull();
		expect(sanitizeCrashReport(null)).toBeNull();
	});

	test('unknown platform falls back to web, long fields are cut', () => {
		const r = sanitizeCrashReport({...base, platform: 'tv', message: 'x'.repeat(5000)});
		expect(r?.platform).toBe('web');
		expect(r?.message.length).toBe(1000);
	});
});

describe('grouping', () => {
	test('resolved key skips node_modules and ignores the line', () => {
		const resolved = [
			{fn: 'a', source: 'node_modules/react-dom/cjs/x.js', line: 1, column: 1, name: 'x'},
			{fn: 'b', source: 'client/components/timer/Timer.tsx', line: 120, column: 4, name: 'time'},
		];
		expect(topFrameKey(resolved, [])).toBe('client/components/timer/Timer.tsx:time');
		const moved = [{...resolved[1], line: 300}];
		expect(topFrameKey(moved, [])).toBe('client/components/timer/Timer.tsx:time');
	});

	test('unresolved key is the file name and function of the first frame', () => {
		expect(topFrameKey([null], parseStack(CHROME_STACK))).toBe('app.min.js:Xe');
		expect(topFrameKey([], [])).toBeNull();
	});

	test('message normalisation merges ids and long numbers, keeps React error numbers', () => {
		expect(normalizeMessage('item 48213 not found')).toBe('item <n> not found');
		expect(normalizeMessage('user 5ca1a482-27a0-48d3-a593-305d06d14c33 gone')).toBe('user <id> gone');
		expect(normalizeMessage('Minified React error #418; visit https://react.dev/errors/418?args[]=a&args[]=b'))
			.toBe('Minified React error #418; visit https://react.dev/errors/418');
	});

	test('fingerprint is stable for the same normalized message and key', () => {
		const a = crashFingerprint('item 11111 not found', 'Timer.tsx:time');
		expect(a).toBe(crashFingerprint('item 22222 not found', 'Timer.tsx:time'));
		expect(a).not.toBe(crashFingerprint('item 22222 not found', 'Other.tsx:time'));
		expect(a).toHaveLength(40);
	});
});

describe('describeUserAgent', () => {
	test.each([
		[
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_12_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/103.0.0.0 Safari/537.36',
			{browser: 'Chrome 103', os: 'macOS 10.12'},
		],
		[
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
			{browser: 'Edge 120', os: 'Windows 10/11'},
		],
		[
			'Mozilla/5.0 (Linux; Android 14; SM-S911B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 ZktTimerApp',
			{browser: 'Android WebView 131', os: 'Android 14'},
		],
		[
			'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 ZktTimerApp',
			{browser: 'iOS WebView', os: 'iOS 17.1'},
		],
		[
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
			{browser: 'Safari 17', os: 'macOS 10.15'},
		],
		['Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0', {browser: 'Firefox 121', os: 'Linux'}],
		['', {browser: 'Other', os: 'Other'}],
	])('%s', (ua, expected) => {
		expect(describeUserAgent(ua)).toEqual(expected);
	});
});
