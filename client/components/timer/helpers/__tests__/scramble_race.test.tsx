/**
 * A scramble takes a different time for every puzzle, so two quick choices can finish in the wrong
 * order. The slow first one (a Square-1 state) used to replace the scramble of the second one.
 */
const mockSettings: Record<string, any> = {};
let mockStore: Record<string, any> = {};
const mockWorker: { type: string; finish: (scramble: string) => void }[] = [];

jest.mock('../../../../util/scramble-worker-manager', () => ({
	initScrambleWorker: jest.fn(),
	generateScrambleAsync: (type: string) =>
		new Promise((resolve) => mockWorker.push({ type, finish: resolve })),
}));
jest.mock('../../../../db/settings/query', () => ({
	getSetting: (key: string) => mockSettings[key],
	getSettings: () => mockSettings,
}));
jest.mock('../../../../db/settings/update', () => {
	const setSetting = (key: string, value: any) => {
		mockSettings[key] = value;
	};
	return {
		setSetting,
		setSettings: (values: Record<string, any>) => Promise.resolve(Object.assign(mockSettings, values)),
		setCubeType: (id: string) => setSetting('cube_type', id),
		setScrambleTopColor: (face: string) => setSetting('scramble_top_color', face),
		toggleSetting: jest.fn(),
	};
});
jest.mock('../../../../db/solves/query', () => ({}));
jest.mock('../params', () => ({
	setTimerParam: (key: string, value: any) => {
		mockStore[key] = value;
	},
	setTimerParams: (value: Record<string, any>) => Object.assign(mockStore, value),
}));

import React from 'react';
import ReactDOM from 'react-dom/server';
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { commitScramble, resetScramble } from '../scramble';
import { applyTimerBucket } from '../session_bucket';

const mockContext = React.createContext<any>({ cubeType: 'wca', matchMode: false, headerOptions: {} });
const Nothing = () => null;

/** The timer header with everything but its scramble work left out; returns what its picker calls. */
function openHeader(): (cubeType: string, subset?: string | null) => void {
	let onChange: (cubeType: string, subset?: string | null) => void;
	const stubs: Record<string, any> = {
		'react-hotkeys': { GlobalHotKeys: (props: any) => props.children },
		'../Timer': { TimerContext: mockContext },
		'./BucketPicker': {
			__esModule: true,
			default: (props: any) => {
				onChange = props.onChange;
				return null;
			},
		},
		'../../../util/hooks/useGeneral': { useGeneral: () => false },
		'../../../util/hooks/useSettings': { useSettings: (key: string) => mockSettings[key] },
		'../../../util/hooks/useMe': { useMe: () => null },
	};
	// The real modules are the ones that make or place a scramble; the rest is chrome.
	const real = /^react$|bem$|helpers\/|scramble_|cubes\/util$|db\/settings|timer\/hotkeys$/;
	const source = fs.readFileSync(path.join(__dirname, '../../header_control/HeaderControl.tsx'), 'utf8');
	const { outputText } = ts.transpileModule(source, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true },
	});
	const load = (id: string) => {
		if (stubs[id]) return stubs[id];
		if (!real.test(id)) return { __esModule: true, default: Nothing };
		return require(id.startsWith('.') ? path.join(__dirname, '../../header_control', id) : id);
	};
	const exports: any = {};
	new Function('require', 'exports', outputText)(load, exports);
	ReactDOM.renderToStaticMarkup(React.createElement(exports.default));
	return onChange;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Lets the pending request for one worker scramble type end now. */
async function finish(type: string, scramble: string) {
	mockWorker.find((job) => job.type === type).finish(scramble);
	await settle();
}
const context = (cubeType: string, scrambleSubset: string | null) => ({ cubeType, scrambleSubset }) as any;

beforeEach(() => {
	mockStore = {};
	mockWorker.length = 0;
	Object.assign(mockSettings, { cube_type: 'wca', scramble_subset: '333', scramble_top_color: null, scramble_color_neutral: 'none' });
});

describe('two scrambles asked for in a row', () => {
	it('header: a cube, then at once one of its scramble types', async () => {
		const pick = openHeader();
		pick('sq1');
		pick('sq1', 'sq1t');
		await settle();
		const twist = mockStore.scramble;
		expect(twist).toBeTruthy();

		await finish('sqrs', 'LATE');
		expect(mockStore.scramble).toBe(twist);
		expect(mockStore.originalScramble).toBe(twist);
	});

	it('a refresh, then another bucket', async () => {
		resetScramble(context('sq1', 'sqrcsp'));
		resetScramble(context('wca', 'clock'));
		await settle();
		const clock = mockStore.scramble;
		await finish('sqrcsp', 'LATE');
		expect(mockStore.scramble).toBe(clock);
	});

	it('the header, then the bucket of the session just opened', async () => {
		openHeader()('sq1', 'sq1pll');
		applyTimerBucket('wca', 'clock');
		await settle();
		const clock = mockStore.scramble;
		await finish('sq1pll', 'LATE');
		expect(mockStore.scramble).toBe(clock);
	});

	it('a scramble put up by hand, such as a locked one, is not replaced either', async () => {
		resetScramble(context('333cfop', 'pll'));
		commitScramble('LOCKED');
		await settle();
		await finish('pll', 'LATE');
		expect(mockStore.scramble).toBe('LOCKED');
	});

	it('the last one is shown when it is the slow one', async () => {
		const pick = openHeader();
		pick('wca', 'clock');
		pick('333cfop', 'oll');
		await settle();
		await finish('oll', "R U R'");
		expect(mockStore.scramble).toBe("R U R'");
	});
});
