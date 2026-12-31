import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

/**
 * The timer page scrolls when there is text under it (home_info). These are the presses and
 * touches that must not turn into a solve, a jump or an overlay because of that. The real
 * components run here on a stand-in for React's hooks and the browser's listeners.
 */
const CLIENT = path.join(__dirname, '../../..');

jest.useFakeTimers({doNotFake: ['performance']} as any);

let listeners: Record<string, (e: any) => void>;
let state: Record<string, any>;
let refs: any[];
let refIndex: number;
let states: Record<number, any>;
let stateIndex: number;
let effects: {deps: any[]; cleanup?: () => void}[];
let effectIndex: number;

const useEffect = (run: () => any, deps: any[]) => {
	const at = effectIndex++;
	const last = effects[at];
	if (last && deps && deps.every((dep, i) => dep === last.deps[i])) return;
	last?.cleanup?.();
	effects[at] = {deps, cleanup: run() || undefined};
};
const React = {
	createElement: (type: any, props: any, ...children: any[]) => ({type, props: {...props, children}}),
	memo: (component: any) => component,
	lazy: () => () => null,
	forwardRef: (component: any) => component,
	createContext: () => ({}),
	useContext: () => state.context,
	useRef: (first: unknown) => (refs[refIndex++] ??= {current: first}),
	useState: (first: unknown) => {
		const at = stateIndex++;
		if (!(at in states)) states[at] = first;
		return [states[at], (next: unknown) => (states[at] = next)];
	},
	useEffect,
	useLayoutEffect: useEffect,
};

function load(file: string, stubs: Record<string, any> = {}): any {
	const {outputText} = ts.transpileModule(fs.readFileSync(path.join(CLIENT, file), 'utf8'), {
		compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true},
	});
	const known: Record<string, any> = {
		react: {__esModule: true, default: React, ...React},
		'react-dom': {__esModule: true, default: {createPortal: (node: any) => node}},
		'react-i18next': {useTranslation: () => ({t: (key: string) => key})},
		...stubs,
	};
	// Anything these tests say nothing about answers undefined.
	const silent = new Proxy({__esModule: true}, {get: (o: any, k) => (k in o ? o[k] : () => undefined)});
	const exports: any = {};
	new Function('require', 'exports', outputText)((id: string) => {
		const key = Object.keys(known).find((name) => id === name || id.endsWith(`/${name}`));
		return key ? known[key] : silent;
	}, exports);
	return exports;
}

const LISTEN = {useWindowListener: (type: string, fn: (e: any) => void) => void (listeners[type] = fn)};
const BLOCK = {__esModule: true, default: (name: string) => (part: any) => `zt-${name}${typeof part === 'string' ? `__${part}` : ''}`};

function draw(component: any, props: any = {}) {
	refIndex = stateIndex = effectIndex = 0;
	return component(props);
}

/** Every element under `node`, in order. */
function elements(node: any): any[] {
	if (Array.isArray(node)) return node.flatMap(elements);
	return node?.props ? [node, ...elements(node.props.children)] : [];
}

const page = {scrollY: 0, scrollTo: jest.fn()};
/** The phone timer's own scroll box, and whether there is text under the timer. */
const box = {scrollTop: 0, withInfo: true};
const spaceTarget = () => ({'helpers/space_target': load('components/timer/helpers/space_target.ts')});
const g = global as any;

beforeEach(() => {
	page.scrollTo.mockClear();
	page.scrollY = 0;
	box.scrollTop = 0;
	box.withInfo = true;
	listeners = {};
	refs = [];
	states = {};
	effects = [];
	state = {context: {}};
	g.window = page;
	g.document = {body: {}, querySelector: (sel: string): any => (box.withInfo && /--withInfo .*__mobile-layout$/.test(sel) ? box : null)};
});

afterEach(() => {
	delete g.window;
	delete g.document;
});

describe('HomeInfo', () => {
	const press = (over: Record<string, unknown>) => {
		const e = {repeat: true, code: 'ArrowDown', preventDefault: jest.fn(), ...over};
		listeners.keydown(e);
		return e.preventDefault.mock.calls.length > 0;
	};
	const homeInfo = (held: string[]) =>
		load('components/timer/home_info/HomeInfo.tsx', {
			'styles/bem': BLOCK,
			'hooks/useListener': LISTEN,
			'helpers/hotkeys': {heldSinceSolve: (code: string) => held.includes(code)},
		}).default;

	it('keeps the page still under the key that stopped the solve, until it comes up', () => {
		const held = ['ArrowDown'];
		draw(homeInfo(held), {hidden: false});
		expect(press({})).toBe(true);
		held.length = 0;
		expect(press({})).toBe(false);
	});

	it('leaves a key held while reading alone', () => {
		draw(homeInfo([]), {hidden: false});
		expect(press({})).toBe(false);
	});

	it('goes to the top when a solve or an inspection takes the screen', () => {
		const HomeInfo = homeInfo([]);
		draw(HomeInfo, {hidden: false});
		expect(page.scrollTo).not.toHaveBeenCalled();
		draw(HomeInfo, {hidden: true});
		expect(page.scrollTo).toHaveBeenCalledWith({top: 0});
	});
});

describe('heldSinceSolve', () => {
	it('knows the key that stopped the solve while it is down, and no key pressed after it', () => {
		const keys: Record<string, (e: any) => void> = {};
		const store: Record<string, any> = {timeStartedAt: new Date()};
		g.window = {addEventListener: (type: string, fn: any) => (keys[type] = fn)};
		const {heldSinceSolve} = load('components/timer/helpers/hotkeys.ts', {
			'store/getTimer': {getTimerStore: (key: string) => store[key]},
		});
		keys.keydown({key: 'ArrowDown', code: 'ArrowDown'});
		store.timeStartedAt = null;
		expect(heldSinceSolve('ArrowDown')).toBe(true);
		keys.keyup({key: 'ArrowDown', code: 'ArrowDown'});
		expect(heldSinceSolve('ArrowDown')).toBe(false);
		keys.keydown({key: 'ArrowDown', code: 'ArrowDown'});
		expect(heldSinceSolve('ArrowDown')).toBe(false);
	});
});

describe('the virtual cube on a phone', () => {
	const setTimerParams = jest.fn();

	function tap(reading: boolean) {
		setTimerParams.mockClear();
		state.context = {infoBelow: true, cubeType: '333'};
		const {default: VirtualCube} = load('components/timer/virtual_cube/VirtualCube.tsx', {
			'styles/bem': BLOCK,
			'hooks/useListener': LISTEN,
			'hooks/useGeneral': {useGeneral: (key: string) => key === 'mobile_mode'},
			'helpers/params': {setTimerParams},
			'helpers/space_target': {readingBelowTimer: (infoBelow: boolean) => infoBelow && reading},
			'helpers/touch_target': {classifyTouchTarget: () => ({blocked: false, insideTimer: true})},
		});
		draw(VirtualCube);
		listeners.touchend({target: {closest: (): any => null}});
	}

	it('brings the timer back on a tap from the text, and starts nothing', () => {
		tap(true);
		expect(page.scrollTo).toHaveBeenCalledWith({top: 0});
		expect(setTimerParams).not.toHaveBeenCalled();
	});

	it('is armed by a tap at the top', () => {
		tap(false);
		expect(setTimerParams).toHaveBeenCalledWith({virtualArmed: true});
	});
});

describe('the scramble picture', () => {
	const at = {touches: [{clientX: 10, clientY: 10}]};
	let ScrambleVisual: any;
	const picture = () =>
		elements(draw(ScrambleVisual, {cubeType: '333', scramble: 'R U'})).find((e) => e.props.onTouchStart).props;
	const enlarged = () =>
		elements(draw(ScrambleVisual, {cubeType: '333', scramble: 'R U'})).some((e) => /expanded-overlay/.test(e.props.className ?? ''));

	beforeEach(() => {
		ScrambleVisual = load('components/modules/scramble/ScrambleVisual.tsx', {
			'styles/bem': BLOCK,
			'hooks/useGeneral': {useGeneral: () => true},
			'hooks/useBackdropClose': {useBackdropClose: () => ({})},
			...spaceTarget(),
		}).default;
	});

	it('is enlarged by a long press', () => {
		picture().onTouchStart(at);
		jest.advanceTimersByTime(500);
		expect(enlarged()).toBe(true);
	});

	it('stays small when the browser takes the touch to scroll the page', () => {
		const props = picture();
		props.onTouchStart(at);
		props.onTouchCancel();
		jest.advanceTimersByTime(500);
		expect(enlarged()).toBe(false);
	});

	it('stays small when the page moved under a slow finger', () => {
		picture().onTouchStart(at);
		page.scrollY = 20;
		jest.advanceTimersByTime(500);
		expect(enlarged()).toBe(false);
	});

	it('stays small when the timer box moved instead, only with text below', () => {
		picture().onTouchStart(at);
		box.scrollTop = 45;
		jest.advanceTimersByTime(500);
		expect(enlarged()).toBe(false);

		box.withInfo = false;
		picture().onTouchStart(at);
		box.scrollTop = 0;
		jest.advanceTimersByTime(500);
		expect(enlarged()).toBe(true);
	});
});

describe('the scramble on a phone', () => {
	const at = {touches: [{clientX: 10, clientY: 10}]};

	function touch(scrolled: number, boxScrolled = 0) {
		state.context = {scramble: 'R U', cubeType: '333'};
		const {default: MobileTimerScramble} = load('components/timer/MobileTimerScramble.tsx', {
			'styles/bem': BLOCK,
			'hooks/useFitTextToBox': {useFitTextToBox: () => ({})},
			...spaceTarget(),
		});
		const text = elements(draw(MobileTimerScramble)).find((e) => e.props.onTouchStart).props;
		text.onTouchStart(at);
		page.scrollY = scrolled;
		box.scrollTop = boxScrolled;
		text.onTouchEnd();
		return elements(draw(MobileTimerScramble)).some((e) => /__expanded$/.test(e.props.className ?? ''));
	}

	it('opens large on a tap', () => {
		expect(touch(0)).toBe(true);
	});

	it('does not open when the finger scrolled the page', () => {
		expect(touch(120)).toBe(false);
	});

	it('does not open when the finger scrolled the timer box, only with text below', () => {
		expect(touch(0, 45)).toBe(false);
		box.withInfo = false;
		box.scrollTop = 0;
		expect(touch(0, 45)).toBe(true);
	});
});

describe('useStableViewportHeight', () => {
	it('drops the height it stored while the bars were folded away, once the page stops scrolling', () => {
		let stored = '';
		let onResize: () => void = () => undefined;
		const win: any = {
			innerHeight: 664,
			innerWidth: 390,
			addEventListener: (type: string, fn: () => void) => type === 'resize' && (onResize = fn),
			removeEventListener: () => undefined,
		};
		g.window = win;
		g.document = {
			documentElement: {style: {setProperty: (_: string, value: string) => (stored = value)}},
			createElement: () => ({style: {}, remove: () => undefined, getBoundingClientRect: () => ({height: 664})}),
			body: {appendChild: () => undefined},
		};
		const {useStableViewportHeight} = load('util/hooks/useStableViewportHeight.ts');
		draw(useStableViewportHeight, true);
		win.innerHeight = 720;
		onResize();
		expect(stored).toBe('720px');

		draw(useStableViewportHeight, false);
		expect(stored).toBe('664px');
		// The keyboard still changes nothing.
		win.innerHeight = 400;
		onResize();
		expect(stored).toBe('664px');
	});
});
