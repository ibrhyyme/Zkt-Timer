import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { getStore, setStore } from '../../../../store';
import { emitEvent } from '../../../../../util/event_handler';
import { computeTargetFacelets } from '../../../../../util/smart_cube/solve_engine';
import { getCameraTimerStatus, resetCameraTimerStatus } from '../../../../../util/camera-timer/status_store';
import { noteWarmupSolve, startWarmup, stopWarmup } from '../../../../../lib/warmup/store';
import { CubeCheckControl, useCubeCheck } from '../useCubeCheck';

/** The cube check's side of the panel: when teaching ends, and what is said once a solve is done. */

// React needs an element to mount into; the hook draws nothing in it.
function element(): any {
	const doc: any = { nodeType: 9, nodeName: '#document', addEventListener() {}, removeEventListener() {}, activeElement: null, defaultView: { HTMLIFrameElement: class {} } };
	return { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: doc, addEventListener() {}, removeEventListener() {}, textContent: '', firstChild: null, lastChild: null };
}

class FakeWorker {
	static last: FakeWorker;
	onmessage: any;
	onerror: any;
	posted: any[] = [];
	constructor() {
		FakeWorker.last = this;
	}
	postMessage(m: any) {
		this.posted.push(m);
	}
	terminate() {}
}

const SCRAMBLE = "R U R' U'";
const COLORS = Object.fromEntries([...'URFDLB'].map((f, i) => [f, [i, i, i]]));
const MANIFEST: any = { v: 1, brain: 'brain-abcdef.js', mediapipe: 'x', scramble: 'scramble-abcdef.js' };
const g = global as any;

let engine: any;
let hook: CubeCheckControl;
let root: ReturnType<typeof createRoot>;
let kept: Record<string, string>;

const Host = ({ context }: any) => {
	hook = useCubeCheck(engine, MANIFEST, context, true, () => {});
	return null;
};
const act = (f: () => void) =>
	(React as any).act(() => {
		f();
	});
const render = (context: any = {}) =>
	act(() => root.render(React.createElement(Host, { context: { cubeType: '333', scrambleSubset: '333o', scramble: SCRAMBLE, ...context } })));

/** The hands went on the pads and the worker read another state than the scramble's. */
function answerAtReady(verdict: string, reason: string | null) {
	engine.cube.ask('ready', computeTargetFacelets(SCRAMBLE), null, 1000);
	engine.cube.take({ displayWidth: 1, displayHeight: 1 }, 1016);
	act(() => FakeWorker.last.onmessage({ data: { type: 'result', kind: 'check', id: FakeWorker.last.posted[0].id, verdict, reason } }));
}
const mismatchAtReady = () => answerAtReady('mismatch', null);

const saved = ['Worker', 'window', 'IS_REACT_ACT_ENVIRONMENT'].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const);
beforeEach(() => {
	kept = {};
	const localStorage = { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v), removeItem: (k: string) => delete kept[k] };
	const set = (k: string, value: any) => Object.defineProperty(g, k, { value, configurable: true, writable: true });
	set('Worker', FakeWorker);
	set('window', { localStorage, addEventListener() {}, removeEventListener() {} });
	set('IS_REACT_ACT_ENVIRONMENT', true);
	engine = { cube: null, note() {} };
	resetCameraTimerStatus();
	root = createRoot(element());
});
afterEach(() => {
	act(() => root.unmount());
	stopWarmup();
	for (const [k, d] of saved) {
		if (d) Object.defineProperty(g, k, d);
		else delete g[k];
	}
});

const taught = () => (kept.zkt_camera_timer_cube = JSON.stringify({ colors: COLORS, on: true }));

it('says that a refused scramble keeps the start back, until the user starts anyway or the scramble changes', () => {
	const refuse = () => {
		engine.cube.ready(computeTargetFacelets(SCRAMBLE), null, 1000, true);
		engine.cube.take({ displayWidth: 1, displayHeight: 1 }, 1016);
		const { posted } = FakeWorker.last;
		act(() => FakeWorker.last.onmessage({ data: { type: 'result', kind: 'check', id: posted[posted.length - 1].id, verdict: 'mismatch', reason: null } }));
	};
	const before = getStore();
	setStore({ getState: () => ({ timer: { scramble: SCRAMBLE } }) } as any);
	taught();
	render();
	refuse();
	expect(getCameraTimerStatus()).toMatchObject({ cubeSays: 'mismatch', startRefused: true });
	render({ scramble: "R U R'" });
	expect(engine.cube.refused).toBe(false);
	render();
	refuse();
	act(() => hook.startAnyway());
	expect(getCameraTimerStatus()).toMatchObject({ cubeSays: null, startRefused: false });
	expect(engine.cube.refused).toBe(false);
	refuse();
	expect(getCameraTimerStatus()).toMatchObject({ cubeSays: 'mismatch', startRefused: false });
	expect(engine.cube.refused).toBe(false);
	setStore(before);
});

it('stops teaching when the puzzle becomes one that cannot be checked', () => {
	render();
	act(() => hook.learn());
	expect(hook.learning).toBe('first');
	render({ cubeType: '222', scrambleSubset: null });
	expect(hook.learning).toBeNull();
	render();
	expect(hook.learning).toBeNull();
});

it('says why teaching ended when the worker cannot be loaded, until it is tried again', () => {
	render();
	act(() => hook.learn());
	engine.cube.take({ displayWidth: 1, displayHeight: 1 }, 0);
	act(() => FakeWorker.last.onerror());
	expect(hook.learning).toBeNull();
	expect(getCameraTimerStatus().cubeSays).toBe('failed');
	act(() => hook.learn());
	expect(getCameraTimerStatus().cubeSays).toBeNull();
});

it('forgets colours that cannot be right, and asks for the cube again', () => {
	taught();
	render();
	answerAtReady('unreadable', 'colors');
	expect(kept.zkt_camera_timer_cube).toBeUndefined();
	expect(hook.setting).toBeNull();
	expect(engine.cube).toBeNull();
	expect(getCameraTimerStatus().cubeSays).toBe('colors');
	act(() => hook.learn());
	expect(getCameraTimerStatus().cubeSays).toBeNull();
	expect(hook.learning).toBe('first');
});

it('leaves the panel as it is until the solve is over', () => {
	taught();
	render({ timeStartedAt: new Date() });
	answerAtReady('unreadable', 'colors');
	expect(hook.setting).not.toBeNull();
	expect(kept.zkt_camera_timer_cube).toBeUndefined();
	render();
	expect(hook.setting).toBeNull();
	expect(getCameraTimerStatus().cubeSays).toBe('colors');
});

it('keeps the colours when a cube just could not be read', () => {
	taught();
	render();
	answerAtReady('unreadable', 'pose');
	expect(hook.setting?.on).toBe(true);
	expect(getCameraTimerStatus().cubeSays).toBeNull();
});

it('starts teaching over', () => {
	render();
	act(() => hook.learn());
	const light = (t: number) => {
		engine.cube.take({ displayWidth: 1, displayHeight: 1 }, t);
		const { id } = FakeWorker.last.posted[FakeWorker.last.posted.length - 1];
		act(() => FakeWorker.last.onmessage({ data: { type: 'result', kind: 'learn', id, ok: false, reason: 'light', missing: ['D', 'L', 'B'], colors: {}, state: { views: [1] }, stickers: [] } }));
	};
	light(0);
	light(3000);
	expect([hook.learning, hook.badLight]).toEqual(['second', true]);
	act(() => hook.learn());
	expect([hook.learning, hook.badLight]).toEqual(['first', false]);
	engine.cube.take({ displayWidth: 1, displayHeight: 1 }, 4000);
	expect(FakeWorker.last.posted.pop().state).toBeNull();
});

it('says after the solve that its scramble did not fit', () => {
	taught();
	render();
	mismatchAtReady();
	act(() => emitEvent('solveSavedEvent', { scramble: SCRAMBLE } as any));
	expect(getCameraTimerStatus().cubeSays).toBe('was_mismatch');
});

it('does not say it about a solve with another scramble', () => {
	taught();
	render();
	mismatchAtReady();
	act(() => emitEvent('solveSavedEvent', { scramble: "F U F'" } as any));
	expect(getCameraTimerStatus().cubeSays).not.toBe('was_mismatch');
});

it('says it in warm-up too, where no solve is saved', () => {
	taught();
	startWarmup();
	render();
	mismatchAtReady();
	act(() => noteWarmupSolve({ id: 'w', scramble: SCRAMBLE } as any));
	expect(getCameraTimerStatus().cubeSays).toBe('was_mismatch');
});
