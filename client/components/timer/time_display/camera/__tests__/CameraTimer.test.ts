import * as fs from 'fs';
import * as path from 'path';
import * as React from 'react';
import * as ts from 'typescript';
import { createRoot } from 'react-dom/client';
import type { CameraTimerManifest } from '../../../../../util/camera-timer/availability';
import { CameraTimerEngine } from '../../../../../util/camera-timer/engine';
import { getCameraTimerStatus, setCameraTimerStatus } from '../../../../../util/camera-timer/status_store';
import { getStore, setStore } from '../../../../store';

/** The Kamera Timer's panel: a page opened from scratch, a picture that is lost, the line under the digits, and the cube check's say in a start. */

let mockManifest: CameraTimerManifest | null | undefined;
const mockNothing = () => null;
let mockLine: any[] = [];
const mockTimer: any = { scramble: "R U R' U'", startEnabled: true, timeStartedAt: null };
const mockContext = {
	cubeType: '333',
	get timeStartedAt() {
		return mockTimer.timeStartedAt;
	},
};
const mockStart = jest.fn(() => (mockTimer.timeStartedAt = new Date()));
const mockInspect = jest.fn(() => (mockTimer.inInspection = true));
const mockSettings: any = { timer_type: 'camera' };
jest.mock('../../../../../util/camera-timer/availability', () => ({ useCameraTimerAvailability: () => mockManifest, cameraCubeUrl: (file: string) => file }));
jest.mock('../../../../common/switch/Switch', () => ({ SwitchFace: mockNothing }));
jest.mock('../../../Timer', () => ({ TimerContext: jest.requireActual('react').createContext(mockContext) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../../../../util/hooks/useMe', () => ({ useMe: () => ({ admin: true }) }));
jest.mock('../../../../../util/hooks/useSettings', () => ({ useSettings: () => false }));
jest.mock('../../../../../db/settings/query', () => ({ getSetting: () => false, getSettings: () => mockSettings }));
jest.mock('../../../helpers/events', () => ({ startTimer: mockStart, startInspection: mockInspect, getInspectionStartedAt: (): null => null }));
jest.mock('../../../header_control/FancyDropdown', () => ({ __esModule: true, default: mockNothing }));
jest.mock('../../../common/ConnectTrigger', () => ({ __esModule: true, default: mockNothing }));
jest.mock('../../camera_clip/CameraClip', () => ({ __esModule: true, default: mockNothing }));
jest.mock('../../start_instructions/StartInstructions', () => ({
	__esModule: true,
	default: (props: any): null => {
		mockLine = props.children;
		return null;
	},
}));

// Jest here cannot load a stylesheet, so the component is compiled with its own import left out.
function loadCameraTimer(): React.FC {
	const source = fs.readFileSync(path.join(__dirname, '../CameraTimer.tsx'), 'utf8');
	const { outputText } = ts.transpileModule(source, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true },
	});
	const exports: any = {};
	const load = (id: string) => (id.endsWith('.scss') ? {} : require(id.startsWith('.') ? path.join(__dirname, '..', id) : id));
	new Function('require', 'exports', outputText)(load, exports);
	return exports.default;
}
const CameraTimer = loadCameraTimer();

// The few parts of the DOM React writes to.
class FakeNode {
	nodeType = 1;
	namespaceURI = 'http://www.w3.org/1999/xhtml';
	style: any = {};
	children: FakeNode[] = [];
	parentNode: FakeNode | null = null;
	textContent = '';
	nodeName: string;
	tagName: string;
	ownerDocument: any;
	constructor(name: string, doc: any) {
		this.nodeName = this.tagName = name.toUpperCase();
		this.ownerDocument = doc;
	}
	appendChild(c: FakeNode) {
		return this.insertBefore(c, null);
	}
	insertBefore(c: FakeNode, before: FakeNode | null) {
		if (c.parentNode) c.parentNode.removeChild(c);
		this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, c);
		c.parentNode = this;
		return c;
	}
	removeChild(c: FakeNode) {
		this.children.splice(this.children.indexOf(c), 1);
		c.parentNode = null;
		return c;
	}
	setAttribute() {}
	removeAttribute() {}
	addEventListener() {}
	removeEventListener() {}
	getContext(): null {
		return null;
	}
}

const g = global as any;
const saved = ['window', 'document', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'Worker', 'IS_REACT_ACT_ENVIRONMENT'].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const);
const MANIFEST: CameraTimerManifest = { v: 1, brain: 'brain-abcdef.js', mediapipe: 'x', scramble: null };
let doc: any;
let host: FakeNode;
let root: ReturnType<typeof createRoot>;
let error: jest.SpyInstance;
const act = (f: () => void) =>
	(React as any).act(() => {
		f();
	});
const render = () => act(() => root.render(React.createElement(CameraTimer)));

beforeEach(() => {
	doc = { nodeType: 9, nodeName: '#document', addEventListener() {}, removeEventListener() {}, activeElement: null, hidden: false, visibilityState: 'visible' };
	doc.createElement = doc.createElementNS = (a: string, b?: string) => new FakeNode(typeof b === 'string' ? b : a, doc);
	doc.createTextNode = (text: string) => Object.assign(new FakeNode('#text', doc), { nodeType: 3, nodeValue: text });
	const win: any = { document: doc, HTMLIFrameElement: class {}, addEventListener() {}, removeEventListener() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
	doc.defaultView = win;
	Object.defineProperty(g, 'window', { value: win, configurable: true });
	Object.defineProperty(g, 'document', { value: doc, configurable: true });
	Object.defineProperty(g, 'getComputedStyle', { value: () => ({ getPropertyValue: () => '' }), configurable: true });
	Object.defineProperty(g, 'requestAnimationFrame', { value: () => 1, configurable: true });
	Object.defineProperty(g, 'cancelAnimationFrame', { value: () => {}, configurable: true });
	g.IS_REACT_ACT_ENVIRONMENT = true;
	error = jest.spyOn(console, 'error').mockImplementation(() => {});
	host = new FakeNode('div', doc);
	root = createRoot(host as any);
	mockManifest = MANIFEST;
});
afterEach(() => {
	act(() => root.unmount());
	jest.restoreAllMocks();
	for (const [k, d] of saved) {
		if (d) Object.defineProperty(g, k, d);
		else delete g[k];
	}
});

it('draws the panel when the manifest comes after the first render', () => {
	mockManifest = undefined;
	render();
	expect(host.children).toHaveLength(0);

	mockManifest = MANIFEST;
	render();
	expect(host.children).toHaveLength(1);
	expect(error).not.toHaveBeenCalled();
});

/** The panel's engine; its results and status are the test's to give. */
function openEngine(): any {
	const subscribe = jest.spyOn(CameraTimerEngine.prototype, 'subscribe');
	render();
	return subscribe.mock.instances[0];
}

describe('a picture that is lost', () => {
	it('takes the green with it, and comes back without', () => {
		const engine = openEngine();
		const say = (status: object) => act(() => engine.setStatus(status));
		say({ stage: 'running' });
		act(() => setCameraTimerStatus({ green: true }));
		say({ stage: 'error', error: 'camera' });
		expect(getCameraTimerStatus()).toMatchObject({ engaged: false, green: false });
		// The answer about a frame that was still with the brain.
		act(() => setCameraTimerStatus({ green: true }));
		say({ stage: 'running', error: null });
		expect(getCameraTimerStatus()).toMatchObject({ engaged: true, green: false });
	});
});

describe('with a timer', () => {
	const PADS = [{ x: 0.3, y: 0.6, scale: 0.1 }, { x: 0.7, y: 0.6, scale: 0.1 }];
	let before: any;
	let worker: any;
	let engine: any;
	let t: number;
	let startT: number | null;

	/** Opens the panel with a taught cube; `on`: the cube check. */
	function open(on: boolean) {
		const colors = Object.fromEntries([...'URFDLB'].map((face) => [face, [0, 0, 0]]));
		g.window.localStorage.getItem = (key: string) => (key === 'zkt_camera_timer_cube' ? JSON.stringify({ colors, on }) : null);
		mockManifest = { ...MANIFEST, scramble: 'scramble-abcdef.js' };
		engine = openEngine();
		act(() => engine.setStatus({ stage: 'running' }));
	}
	const result = (state: string, type?: string) =>
		act(() => {
			t += 16;
			if (type === 'start') startT = t;
			engine.latest = { hands: [], snap: { state, startT, pendingStopT: null, armMs: 0, stopRunMs: 0, pads: PADS, palms: PADS } };
			if (engine.cube?.wants(t)) engine.cube.take({ displayWidth: 1, displayHeight: 1 }, t);
			engine.setStatus({ padState: state });
			engine.onResult({ t, id: t, ms: 0, hands: [], events: type ? [{ type, t, frame: 0 }] : [], snap: engine.latest.snap, nextMs: 0 });
		});
	const answer = (verdict: string) => act(() => worker.onmessage({ data: { type: 'result', kind: 'check', id: worker.posted[worker.posted.length - 1].id, verdict, reason: null } }));
	const link = () => mockLine[2]?.props?.children.find((c: any) => c?.props?.onClick);

	beforeEach(() => {
		t = Math.round(performance.now()) - 500;
		worker = startT = null;
		mockTimer.timeStartedAt = null;
		mockTimer.inInspection = mockSettings.inspection = false;
		mockStart.mockClear();
		mockInspect.mockClear();
		before = getStore();
		setStore({ getState: () => ({ timer: mockTimer, general: { modals: [] } }), dispatch() {}, subscribe: () => () => {} } as any);
		g.Worker = class {
			posted: any[] = [];
			constructor(url: string) {
				if (url.startsWith('scramble')) worker = this;
			}
			postMessage(m: any) {
				this.posted.push(m);
			}
			terminate() {}
		};
	});
	afterEach(() => {
		setStore(before);
	});

	it('starts at once with the cube check off: nothing is asked, held or said', () => {
		open(false);
		expect(engine.cube).toBeNull();
		result('ready', 'ready');
		expect(getCameraTimerStatus()).toMatchObject({ green: true, cubeSays: null, startRefused: false });
		result('solving', 'start');
		expect(mockStart).toHaveBeenCalledTimes(1);
		expect(worker).toBeNull();
	});

	it('names the hand that is not in the picture while the time runs, one line at a time', () => {
		open(false);
		result('ready', 'ready');
		result('solving', 'start');
		const say = (missingHand: string | null) => act(() => engine.setStatus({ missingHand }));
		act(() => setCameraTimerStatus({ holdHint: true }));
		say('right');
		expect(mockTimer.timeStartedAt).toBeTruthy();
		expect(mockLine[1]).toBe('camera_timer.missing_hand_right');
		say(null);
		expect(mockLine[1]).toBe('camera_timer.hold_to_stop');
	});

	it('does not start a scramble that does not fit with the cube check on, until told to start anyway', () => {
		open(true);
		result('ready', 'ready');
		result('ready');
		expect(getCameraTimerStatus().green).toBe(false);
		answer('mismatch');
		result('ready');
		expect(getCameraTimerStatus()).toMatchObject({ green: false, cubeSays: 'mismatch', startRefused: true });
		result('solving', 'start');
		expect(mockStart).not.toHaveBeenCalled();

		result('idle');
		expect(mockLine[1]).toBe('camera_timer.cube_mismatch');
		act(() => link().props.onClick());
		result('ready', 'ready');
		expect(getCameraTimerStatus()).toMatchObject({ green: true, startRefused: false });
		result('solving', 'start');
		expect(mockStart).toHaveBeenCalledTimes(1);
	});

	it('only says that the scramble does not fit when inspection began before the answer', () => {
		mockSettings.inspection = true;
		open(true);
		result('ready', 'ready');
		result('ready');
		result('solving', 'start');
		expect(mockInspect).toHaveBeenCalledTimes(1);
		result('idle');
		answer('mismatch');
		expect(getCameraTimerStatus()).toMatchObject({ cubeSays: 'mismatch', startRefused: false });
		expect(mockLine[1]).toBe('camera_timer.cube_mismatch');
		expect(link()).toBeUndefined();

		result('ready', 'ready');
		result('solving', 'start');
		expect(mockStart).toHaveBeenCalledTimes(1);
	});
});
