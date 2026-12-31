/**
 * What the timer's scale does to the components that use it, and what moving the window does to
 * the scale. The hooks run in the small runtime below: state, refs and effects as React keeps
 * them between two renders, with plain objects in place of the page's elements.
 */
interface Cell {
	value?: any;
	deps?: any[];
	cleanup?: () => void;
}
const mockRuntime = { cells: [] as Cell[], next: 0, effects: [] as (() => void)[], contexts: new Map<any, any>() };
const mockSettings: Record<string, any> = {};
const mockCubes: any[] = [];

jest.mock('react', () => {
	const actual = jest.requireActual('react');
	const cell = (): Cell => (mockRuntime.cells[mockRuntime.next++] ??= {});
	const changed = (c: Cell, deps?: any[]) => !deps || !c.deps || deps.some((d, i) => !Object.is(d, c.deps[i]));
	const useEffect = (effect: () => any, deps?: any[]) => {
		const c = cell();
		if (!changed(c, deps)) return;
		c.deps = deps;
		mockRuntime.effects.push(() => {
			c.cleanup?.();
			c.cleanup = effect();
		});
	};
	const useMemo = (make: () => any, deps?: any[]) => {
		const c = cell();
		if (changed(c, deps)) Object.assign(c, { value: make(), deps });
		return c.value;
	};
	return {
		...actual,
		useRef: (value: any) => {
			const c = cell();
			return (c.value ??= { current: value });
		},
		useState: (initial: any) => {
			const c = cell();
			if (!('value' in c)) c.value = typeof initial === 'function' ? initial() : initial;
			return [c.value, (next: any) => (c.value = typeof next === 'function' ? next(c.value) : next)];
		},
		useEffect,
		useLayoutEffect: useEffect,
		useMemo,
		useCallback: (fn: any, deps?: any[]) => useMemo(() => fn, deps),
		useContext: (context: any) => mockRuntime.contexts.get(context),
	};
});
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../../../util/hooks/useSettings', () => ({ useSettings: (key: string) => mockSettings[key] }));
jest.mock('../../../../util/device-profile', () => ({ getDeviceProfile: () => ({ touchFirst: false }) }));
jest.mock('../../../../util/hooks/useGeneral', () => ({ useGeneral: () => false }));
jest.mock('../../../../util/hooks/useSmartCubeStore', () => ({ useSmartCubeStore: () => false }));
jest.mock('../../../../util/hooks/useLatestSolve', () => ({ useLatestSolve: () => null }));
jest.mock('../../../../util/hooks/useIsomorphicLayoutEffect', () => ({
	__esModule: true,
	default: (effect: any, deps: any) => require('react').useEffect(effect, deps),
}));
jest.mock('../../../../util/cube_colors/useCubePalette', () => ({ useCubePalette: () => ({ nxn: ['#fff'] }) }));
jest.mock('../../../../util/app-visibility', () => ({ isAppVisible: () => true, onVisibilityChange: () => () => {} }));
jest.mock('../../../../lib/warmup/store', () => ({ useWarmup: () => null, warmupLocksSolve: () => false }));
jest.mock('../../../../db/settings/update', () => ({ MOBILE_FONT_SIZE_MULTIPLIER: 1 }));
jest.mock('../../../../db/solves/operations', () => ({}));
jest.mock('../../../common/button/Button', () => 'button');
jest.mock('../../../common/copy_text/CopyText', () => 'button');
jest.mock('../../../common/scramble_lines/ScrambleLines', () => 'span');
jest.mock('../../Timer', () => ({ TimerContext: 'TimerContext' }));
jest.mock('../../time_display/timer_scramble/smart_scramble/SmartScramble', () => 'div');
jest.mock('../scramble', () => ({}));
jest.mock('../scramble_lock', () => ({}));
jest.mock('../params', () => ({}));
jest.mock('../scramble_navigation', () => ({ useScrambleForBucket: () => {}, useScrambleHistory: () => ({}) }));
jest.mock('../../smart_cube/cube_view/view_drag', () => ({
	ViewDrag: class {
		reset = jest.fn();
		quat = (q: any) => q;
	},
	followDrag: () => ({ show: () => {}, stop: () => {} }),
}));
jest.mock('../../smart_cube/cube_view/render/cube_pictures', () => ({}));
jest.mock('../../smart_cube/cube_view/render/cube_renderer', () => ({
	CubeRenderer: class {
		canvas = {};
		resize = jest.fn();
		dispose = jest.fn();
		setMoves = jest.fn();
		setActive = jest.fn();
		setFaceColors = jest.fn();
		constructor() {
			mockCubes.push(this);
		}
	},
}));

import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { TimerScaleContext, useTimerScaleControl } from '../useTimerScale';

/** A component from its source, without the stylesheet it imports. */
function load(file: string): any {
	const full = path.join(__dirname, file);
	const { outputText } = ts.transpileModule(fs.readFileSync(full, 'utf8'), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true },
	});
	const exports: any = {};
	const from = (id: string) => (id.endsWith('.scss') ? {} : require(id.startsWith('.') ? path.join(path.dirname(full), id) : id));
	new Function('require', 'exports', outputText)(from, exports);
	return exports.default;
}
const LiveAnalysisSlot = load('../../smart_cube/LiveAnalysisSlot.tsx');
const ScrambleCube = load('../../../modules/scramble/ScrambleCube.tsx');
const TimerScramble = load('../../time_display/timer_scramble/TimerScramble.tsx');

/** One render: the component, the elements its refs point to, then its effects. */
function render<T>(component: () => T, nodes: any[] = []): T {
	mockRuntime.next = 0;
	const tree = component();
	mockRuntime.cells
		.filter((c) => c.value && typeof c.value === 'object' && 'current' in c.value)
		.forEach((c, i) => {
			if (nodes[i] && c.value.current === null) c.value.current = nodes[i];
		});
	mockRuntime.effects.splice(0).forEach((run) => run());
	return tree;
}

/** The first element of this kind in a rendered tree. */
function find(tree: any, match: (element: any) => boolean): any {
	if (Array.isArray(tree)) return tree.map((child) => find(child, match)).find(Boolean);
	if (!tree || typeof tree !== 'object') return undefined;
	return match(tree) ? tree : find(tree.props?.children, match);
}

const g = global as any;
const atScale = (scale: number) => mockRuntime.contexts.set(TimerScaleContext, scale);

beforeEach(() => {
	Object.assign(mockRuntime, { cells: [], next: 0, effects: [], contexts: new Map() });
	mockCubes.length = 0;
	g.ResizeObserver = g.MutationObserver = class {
		observe() {}
		disconnect() {}
	};
});
afterEach(() => {
	for (const name of ['ResizeObserver', 'MutationObserver', 'getComputedStyle', 'window', 'document']) delete g[name];
	jest.useRealTimers();
});

describe('the live phase analysis module', () => {
	/** A card with rows in it, laid out as a browser would at this zoom. */
	function card(scale: number) {
		const classes = new Set<string>();
		const vars: Record<string, string> = {};
		const root = {
			clientHeight: 500,
			scrollHeight: 0,
			style: { setProperty: (name: string, value: string) => (vars[name] = value) },
			classList: {
				toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
				remove: (name: string) => classes.delete(name),
			},
		};
		// 400 px wide with the recognition split beside the times, 250 with it underneath.
		const ladder = {
			style: {},
			querySelector: () => ({}),
			getBoundingClientRect: () => ({ width: (classes.has('zt-live-analysis-slot--measuring') ? 250 : 400) * scale }),
		};
		const target = {
			clientWidth: 380,
			scrollHeight: 200,
			querySelector: (selector: string) => (selector === '.zt-live-analysis' ? ladder : null),
		};
		return { nodes: [root, target, { textContent: '' }], vars };
	}

	it.each([0.85, 1, 1.1])('sizes its rows the same in a timer at %s', (scale) => {
		g.getComputedStyle = () => ({ gridTemplateColumns: '380px' });
		atScale(scale);
		const { nodes, vars } = card(scale);
		render(LiveAnalysisSlot, nodes);
		expect(vars['--zt-live-scale']).toBe('1.5');
	});
});

describe('the scramble field', () => {
	const fieldKey = (editScramble: boolean, scale: number) => {
		atScale(scale);
		mockRuntime.contexts.set('TimerContext', { cubeType: '333', scramble: "R U R'", editScramble });
		return find(render(TimerScramble), (element) => element.props?.placeholder === 'scramble').key;
	};

	it('is not replaced under the cursor when the window changes size', () => {
		const before = fieldKey(true, 0.85);
		expect(fieldKey(true, 1.1)).toBe(before);
		// Done editing: the new size is taken.
		expect(fieldKey(false, 1.1)).not.toBe(before);
	});

	it('is measured again under another scale while nobody types', () => {
		expect(fieldKey(false, 1.1)).not.toBe(fieldKey(false, 0.85));
	});
});

describe('the 3D scramble cube', () => {
	it('keeps its renderer and its view when the timer changes size', () => {
		const LiveCube = (ScrambleCube({ size: 3, scramble: 'R U' }) as any).type;
		const nodes = [{ clientWidth: 240, clientHeight: 200 }, { style: {}, appendChild: () => {} }];
		const draw = (scale: number) => {
			atScale(scale);
			render(() => LiveCube({ size: 3, scramble: 'R U' }), nodes);
		};
		draw(1);
		draw(1.1);
		expect(mockCubes).toHaveLength(1);
		expect(mockCubes[0].dispose).not.toHaveBeenCalled();
		expect(mockCubes[0].resize).toHaveBeenLastCalledWith(200, 1.1);
	});
});

describe('the window moved to another screen', () => {
	const listeners: Record<string, () => void> = {};
	const target = () => ({
		addEventListener: (name: string, fn: () => void) => (listeners[name] = fn),
		removeEventListener: (name: string) => delete listeners[name],
	});
	const scale = () => render(() => useTimerScaleControl(true, false));

	beforeEach(() => {
		// @types/jest is older than this option.
		(jest as any).useFakeTimers({ legacyFakeTimers: true });
		const probe = { style: {}, getBoundingClientRect: () => ({ width: 200 }), remove: () => {} };
		g.document = { createElement: () => probe, body: { appendChild: () => {} }, documentElement: target() };
		g.window = {
			...target(),
			outerWidth: 1400,
			outerHeight: 900,
			innerWidth: 1400,
			devicePixelRatio: 1,
			screen: { width: 1920, height: 1080 },
		};
		mockSettings.timer_size_by_screen = { '1920x1080': 100, '2560x1440': 125 };
	});

	// Both screens have the same density and the window keeps its size: no resize is sent.
	it.each(['focus', 'pointerenter'])('takes the size picked for that screen on %s', (event) => {
		expect(scale()).toBe(1);
		g.window.screen = { width: 2560, height: 1440 };
		listeners[event]?.();
		jest.runAllTimers();
		expect(scale()).toBe(1.25);
	});

	it('changes nothing when the window is where it was', () => {
		scale();
		const before = mockRuntime.cells.map((c) => c.value);
		listeners.pointerenter?.();
		jest.runAllTimers();
		mockRuntime.cells.forEach((c, i) => expect(c.value).toBe(before[i]));
	});
});
