import {
	crashFingerprint,
	describeUserAgent,
	isNoise,
	normalizeMessage,
	parseStack,
	sanitizeCrashReport,
	sanitizeSteps,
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

describe('sanitizeSteps', () => {
	const step = (type: unknown, text: unknown, rest = {}) => ({type, text, ms_before: 10, times: 1, ...rest});

	test('keeps the shapes the client sends', () => {
		const steps = [
			step('page', '/user/some%20one'),
			step('press', 'button zt-solve-info__delete'),
			step('press', 'button in zt-sessions__actions 2/3'),
			step('press', 'menuitem'),
			step('request', 'mutation setSetting 503 offline'),
			step('request', 'GET /api/version TypeError'),
			step('network', 'offline'),
		];
		expect(sanitizeSteps(steps)).toEqual(steps);
	});

	test('keeps the newest 15 and bounds text and numbers', () => {
		const many = Array.from({length: 50}, (_, i) => step('page', `/p${i}`));
		expect(sanitizeSteps(many)?.map((s) => s.text)).toEqual(many.slice(-15).map((s) => s.text));
		const [long] = sanitizeSteps([step('page', '/' + 'a'.repeat(5000), {ms_before: -5, times: 1e12})]);
		expect(long).toEqual({type: 'page', text: '/' + 'a'.repeat(159), ms_before: 0, times: 9999});
		expect(sanitizeSteps([step('page', '/a', {ms_before: 'x', times: null})])[0]).toMatchObject({ms_before: 0, times: 1});
	});

	test('drops queries, unknown fields and anything that looks like text', () => {
		expect(
			sanitizeSteps([
				step('page', '/oauth/wca/login?code=secret', {value: 'secret'}),
				step('request', 'GET /api/yt-thumb?q=secret 500'),
				step('press', 'button Send hello to Maria'),
				step('press', 'button zt-chat__send hello'),
				step('request', 'GraphQL error: Maria is taken'),
				step('network', 'wifi Home'),
				step('input', 'secret'),
				step('page', {a: 1}),
				null,
			])
		).toEqual([step('page', '/oauth/wca/login'), step('request', 'GET /api/yt-thumb 500')]);
	});

	test('an older client without steps gives null, and the report still stands', () => {
		expect(sanitizeSteps(undefined)).toBeNull();
		expect(sanitizeCrashReport({kind: 'error', message: 'boom', steps: 'x'})).toMatchObject({message: 'boom', steps: null});
	});
});

describe('grouping', () => {
	test('the recorder around fetch and pushState never names the group', () => {
		const resolved = [
			{fn: 'a', source: 'client/util/crash/breadcrumbs.ts', line: 1, column: 1, name: 'original'},
			{fn: 'b', source: 'client/lib/klipy.ts', line: 9, column: 4, name: 'search'},
		];
		expect(topFrameKey(resolved, [])).toBe('client/lib/klipy.ts:search');
	});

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

	test('the masked server error groups as one, whatever its trace id', () => {
		expect(normalizeMessage('ApolloError: Sunucu hatası oluştu. Hata kodu: e168e71a5e13'))
			.toBe(normalizeMessage('ApolloError: Sunucu hatası oluştu. Hata kodu: 41acedd7e2f3'));
	});

	test('fingerprint is stable for the same normalized message and key', () => {
		const a = crashFingerprint('item 11111 not found', 'Timer.tsx:time');
		expect(a).toBe(crashFingerprint('item 22222 not found', 'Timer.tsx:time'));
		expect(a).not.toBe(crashFingerprint('item 22222 not found', 'Other.tsx:time'));
		expect(a).toHaveLength(40);
	});
});

describe('isNoise', () => {
	test('code that is not ours is dropped: injected bridges, a proxy script', () => {
		expect(isNoise('ReferenceError: zaloJSV2 is not defined', 'ReferenceError: zaloJSV2 is not defined\n    at <anonymous>:1:2')).toBe(true);
		expect(isNoise('ReferenceError: WebViewJavascriptBridge is not defined', 'ReferenceError: x\n    at <anonymous>:1:5803\n    at <anonymous>:1:6423')).toBe(true);
		expect(isNoise('Error: timeout', '@https://zktimer.app/__DLD__b765/resources/frontend.min.js:1853:102')).toBe(true);
	});

	test('our own frames, workers and frameless reports are kept', () => {
		expect(isNoise('TypeError: x', CHROME_STACK)).toBe(false);
		expect(isNoise('TypeError: x', SAFARI_STACK)).toBe(false);
		expect(isNoise('TypeError: x', 'TypeError: x\n    at <anonymous>:1:2\n    at https://localhost/dist/app.min.js?v=1:2:3')).toBe(false);
		expect(isNoise('TypeError: x', 'TypeError: x\n    at https://zktimer.app/dist/scramble-worker.js:4:5')).toBe(false);
		expect(isNoise('{}', '')).toBe(false);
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
