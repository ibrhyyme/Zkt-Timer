import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

/**
 * No key pressed during a solve or an inspection may change or delete a solve, or switch the cube.
 * The key that stopped the timer went on to the shortcuts, which found the timer stopped: "d" wrote
 * a DNF on the previous solve, Backspace deleted it. The real KeyWatcher and the real react-hotkeys
 * run here, on a small stand-in for the browser's event path.
 */
type Listener = (e: any) => void;
class Target {
	listeners: { type: string; fn: Listener; capture: boolean }[] = [];
	addEventListener(type: string, fn: Listener, options?: any) {
		this.listeners.push({ type, fn, capture: options === true || !!options?.capture });
	}
	removeEventListener(type: string, fn: Listener) {
		this.listeners = this.listeners.filter((l) => l.type !== type || l.fn !== fn);
	}
	run(e: any, capture: boolean) {
		for (const l of [...this.listeners]) {
			if (l.type !== e.type || l.capture !== capture) continue;
			l.fn(e);
			// React draws the change before the browser calls the next listener.
			draw();
		}
	}
	dispatchEvent() {}
}

let state: Record<string, any>;
let settings: Record<string, any>;
let done: string[];
let stops: any[][];
let win: Target;
let doc: Target;
let draw: () => void;

const record = (action: string) => () => void done.push(action);
const HELPERS = path.join(__dirname, '../../helpers');

function load(file: string, stubs: Record<string, any>) {
	const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true },
	});
	const exports: any = {};
	// A helper this test says nothing about answers undefined.
	const silent = new Proxy({ __esModule: true }, { get: (o: any, k) => (k in o ? o[k] : () => undefined) });
	new Function('require', 'exports', outputText)((id: string) => stubs[id] ?? silent, exports);
	return exports;
}

/** Opens the timer page: the lists and pickers mount before KeyWatcher's own effects run. */
function openTimer() {
	jest.resetModules();
	const hotkeysLib = require('react-hotkeys');
	const getTimer = { getTimerStore: (key: string) => state[key] };
	const virtualCube = {
		virtualCubeOwnsKeyboard: () => settings.timer_type === 'virtual' && !!state.virtualArmed,
		virtualCubeSelected: () => settings.timer_type === 'virtual',
	};
	const hotkeys = load(path.join(HELPERS, 'hotkeys.ts'), {
		'react-hotkeys': hotkeysLib,
		'../../../util/store/getTimer': getTimer,
		'./virtual_cube': virtualCube,
	});

	const effects: (() => void)[] = [];
	const handlers = new Map<string, Listener>();
	const refs: any[] = [];
	let refIndex = 0;
	let drawn = false;
	const listen = (target: () => Target) => (type: string, fn: Listener) => {
		const id = `${type}:${listenIndex++}`;
		handlers.set(id, fn);
		if (!drawn) effects.push(() => target().addEventListener(type, (e) => handlers.get(id)!(e)));
	};
	let listenIndex = 0;
	const React = {
		createElement: (type: any, props: any) => ({ type, props }),
		useContext: () => ({ ...state, cubeType: 'wca', startEnabled: true }),
		useEffect: (fn: () => void) => void (!drawn && effects.push(fn)),
		useRef: (first: unknown) => (refs[refIndex++] ??= { current: first }),
	};
	const lastSolve = { id: 'previous' };
	const { default: KeyWatcher } = load(path.join(__dirname, '../KeyWatcher.tsx'), {
		react: { __esModule: true, default: React, ...React },
		'react-hotkeys': hotkeysLib,
		'../../../util/timer/hotkeys': { HOTKEY_MAP: {} },
		'../helpers/hotkeys': hotkeys,
		'../helpers/key_release': jest.requireActual('../../helpers/key_release'),
		'../helpers/virtual_cube': virtualCube,
		'../helpers/params': {
			setTimerParam: (key: string, value: any) => void (state[key] = value),
			setTimerParams: (params: any) => void Object.assign(state, params),
		},
		'../helpers/events': {
			endTimer: (...args: any[]) => {
				stops.push(args.slice(1));
				state.timeStartedAt = null;
			},
			startTimer: () => void Object.assign(state, { timeStartedAt: new Date(), inInspection: false }),
			startInspection: () => void (state.inInspection = true),
			resetTimerParams: () => void (state.timeStartedAt = null),
		},
		'../helpers/timers': {
			getTimer: () => undefined,
			setTimer: () => undefined,
			stopTimer: () => undefined,
			clearInspectionTimers: () => void (state.inInspection = false),
		},
		'../../../styles/bem': { __esModule: true, default: () => () => 'zt-timer' },
		'../../../util/cubes/util': { getCubeTypeInfoById: () => ({ id: 'wca' }) },
		'../../../util/store/getTimer': getTimer,
		'../../../util/hooks/useGeneral': { useGeneral: (key: string) => (key === 'modals' ? [] : false) },
		'../../../util/hooks/useSettings': { useSettings: (key: string) => settings[key] },
		'../../../db/settings/query': { getSettings: () => settings, getSetting: (key: string) => settings[key] },
		'../../../util/hooks/useListener': { useWindowListener: listen(() => win), useDocumentListener: listen(() => doc) },
		'../../../../shared/util/solve/multiphase': { isMultiPhaseActive: (count: number) => count > 1 },
		'../../../db/solves/query': { fetchLastSolve: () => lastSolve, buildBucketFilter: () => ({}) },
		'../../../db/solves/update': { deleteSolveDb: record('delete'), deleteAllSolvesInSessionDb: record('clear session') },
		'../../../db/solves/operations': { toggleDnfSolveDb: record('dnf'), togglePlusTwoSolveDb: record('+2') },
	});

	draw = () => {
		refIndex = 0;
		listenIndex = 0;
		KeyWatcher({ children: null });
	};
	draw();
	drawn = true;

	const { HOTKEY_MAP } = jest.requireActual('../../../../util/timer/hotkeys');
	const list = new hotkeysLib.GlobalHotKeys(
		{
			keyMap: HOTKEY_MAP,
			handlers: {
				DELETE_LAST_TIME: record('delete'),
				TOGGLE_OK: record('ok'),
				TOGGLE_PLUS_TWO: record('+2'),
				TOGGLE_DNF: record('dnf'),
				CHANGE_CUBE_222: record('222'),
				TOGGLE_INSPECTION_MODE: record('inspection'),
				// KeyWatcher's own, which this test does not mount.
				RESET_INSPECTION: () => void (state.inInspection = false),
			},
		},
		{}
	);
	list.context = {};
	list.componentDidMount();
	effects.forEach((run) => run());
}

const CODES: Record<string, [string, number]> = {
	' ': ['Space', 32], Backspace: ['Backspace', 8], Alt: ['AltLeft', 18], Control: ['ControlLeft', 17], Escape: ['Escape', 27],
};
const down = new Set<string>();
function send(type: 'keydown' | 'keyup', key: string, repeat = false) {
	if (type === 'keydown') down.add(key);
	else down.delete(key);
	let stopped = false;
	const [code, keyCode] = CODES[key] ?? [/\d/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`, key.toUpperCase().charCodeAt(0)];
	const e = {
		type, key, code, keyCode, repeat,
		altKey: down.has('Alt'), ctrlKey: down.has('Control'), metaKey: false, shiftKey: false,
		target: { tagName: 'BODY', nodeName: 'BODY', localName: 'body' },
		preventDefault: () => undefined,
		stopPropagation: () => void (stopped = true),
	};
	win.run(e, true);
	doc.run(e, false);
	// The library adds its own through the handler properties of the document.
	(doc as any)[`on${type}`]?.(e);
	if (!stopped) win.run(e, false);
}
/** "Alt+z": the first key goes down first and comes up last, as a hand does it. */
function press(combo: string) {
	const keys = combo.split('+');
	keys.forEach((key) => send('keydown', key));
	keys.reverse().forEach((key) => send('keyup', key));
}

const g = global as any;
const before = { window: g.window, document: g.document };
beforeEach(() => {
	down.clear();
	done = [];
	stops = [];
	state = { timeStartedAt: null, inInspection: false, spaceTimerStarted: 0, phaseSplits: [], virtualArmed: false };
	settings = { timer_type: 'keyboard', inspection: false, freeze_time: 0, multi_phase_count: 1, cube_type: 'wca' };
	win = g.window = new Target();
	doc = g.document = new Target();
	openTimer();
});
afterAll(() => Object.assign(g, before));

const KEYS: [string, string][] = [
	['Backspace', 'delete'], ['Control+Backspace', 'clear session'], ['Alt+z', 'delete'], ['d', 'dnf'],
	['1', 'ok'], ['2', '+2'], ['3', 'dnf'], ['Alt+2', '222'], ['i', 'inspection'],
];

describe.each(KEYS)('%s', (combo, action) => {
	it('only stops a running solve, then works on the next press', () => {
		state.timeStartedAt = new Date();
		press(combo);
		expect(done).toEqual([]);
		// One stop, at the moment endTimer itself reads.
		expect(stops).toEqual([[undefined, undefined, undefined]]);
		press(combo);
		expect(done[0]).toBe(action);
	});

	it('does nothing during the inspection, and works after it', () => {
		state.inInspection = true;
		press(combo);
		expect(done).toEqual([]);
		expect(state.inInspection).toBe(true);
		press('Escape');
		expect(state.inInspection).toBe(false);
		press(combo);
		expect(done[0]).toBe(action);
	});

	it('only closes a phase of a multi-phase solve', () => {
		settings.multi_phase_count = 3;
		draw();
		state.timeStartedAt = new Date(Date.now() - 5000);
		const [first] = combo.split('+');
		press(first);
		expect(state.phaseSplits).toHaveLength(1);
		press(combo);
		expect(done).toEqual([]);
	});
});

describe('Escape', () => {
	/** Whether the press reaches a listener on the window, past react-hotkeys on the document. */
	function reachesWindow() {
		const seen = jest.fn();
		win.addEventListener('keydown', seen);
		send('keydown', 'Escape');
		return seen.mock.calls.length > 0;
	}

	it('is left alone during a solve', () => {
		state.timeStartedAt = new Date();
		expect(reachesWindow()).toBe(true);
	});

	it('gives up an inspection as soon as it goes down', () => {
		state.inInspection = true;
		reachesWindow();
		expect(state.inInspection).toBe(false);
	});
});

// They switch the keyboard between languages, and some report no release.
it.each(['ZenkakuHankaku', 'HangulMode', 'HanjaMode', 'KanaMode', 'Eisu', 'Alphanumeric', 'CapsLock'])(
	'%s during a solve does not leave the shortcuts off',
	(key) => {
		state.timeStartedAt = new Date();
		send('keydown', key);
		expect(state.timeStartedAt).toBeNull();
		press('d');
		expect(done).toEqual(['dnf']);
	}
);

describe('a key that stopped the timer and stays down', () => {
	it('lets no other key act', () => {
		state.timeStartedAt = new Date();
		send('keydown', 'x');
		press('d');
		press('Alt+z');
		expect(done).toEqual([]);
		send('keyup', 'x');
		press('d');
		expect(done).toEqual(['dnf']);
	});

	it('keeps the rest of the shortcut quiet when Ctrl comes up first', () => {
		state.timeStartedAt = new Date();
		send('keydown', 'Control');
		send('keydown', 'Backspace');
		send('keyup', 'Control');
		send('keydown', 'Backspace', true);
		expect(done).toEqual([]);
		send('keyup', 'Backspace');
		press('Backspace');
		expect(done).toEqual(['delete']);
	});

	it('is forgotten when the window loses the focus', () => {
		state.timeStartedAt = new Date();
		send('keydown', 'Alt');
		win.run({ type: 'blur' }, false);
		down.clear();
		press('d');
		expect(done).toEqual(['dnf']);
	});
});

it('the turn that solves the virtual cube is not a shortcut', () => {
	settings.timer_type = 'virtual';
	state.virtualArmed = true;
	state.timeStartedAt = new Date();
	// VirtualCube listens on the window, in the capture phase.
	win.addEventListener('keydown', () => Object.assign(state, { virtualArmed: false, timeStartedAt: null }), true);
	press('d');
	expect(done).toEqual([]);
});

it('Space starts from the inspection, and Escape gives up a solve', () => {
	settings.inspection = true;
	draw();
	press(' ');
	expect(state.inInspection).toBe(true);
	press(' ');
	expect(state.timeStartedAt).not.toBeNull();
	press('Escape');
	expect(state.timeStartedAt).toBeNull();
	expect(stops).toEqual([]);
});
