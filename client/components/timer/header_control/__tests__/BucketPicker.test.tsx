import React from 'react';
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

const onChange = jest.fn();
const searchBox = { tagName: 'INPUT', focus: jest.fn() };
const panel = { focus: jest.fn(), querySelector: () => searchBox, querySelectorAll: (): any[] => [] };

const Part = (name: string) => Object.assign(() => null, { part: name });
const Content = Part('content');
let slots: any[] = [];
let slot = 0;
let effects: (() => void)[] = [];
let isOpen = true;
let mockTimer: Record<string, unknown> = {};
const setOpen = jest.fn((next: boolean) => (isOpen = next));

const STUBS: Record<string, any> = {
	// Enough of the hooks to draw the panel again after a click, without a browser.
	react: {
		...React,
		useState: (first: unknown) => {
			const at = slot++;
			slots[at] ??= { value: first };
			return [slots[at].value, (next: unknown) => (slots[at].value = next)];
		},
		useRef: (first: unknown) => (slots[slot++] ??= { current: first }),
		useEffect: (run: () => void, deps: unknown[]) => {
			const at = slot++;
			if (slots[at] && deps.every((dep, i) => dep === slots[at][i])) return;
			slots[at] = deps;
			effects.push(run);
		},
	},
	'@radix-ui/react-popover': { Root: Part('root'), Trigger: Part('trigger'), Portal: Part('portal'), Content },
	'react-i18next': { useTranslation: () => ({ t: (key: string) => key }) },
	'../../common/cube_picker/CubePicker': { CUBE_TYPE_GROUPS: [{ header: '', types: ['wca', '333cfop', '444', 'clock', 'other'] }] },
	'./SubsetPicker': { COLOR_OPTIONS: [{ face: 'U', labelKey: 'face_u', color: '#fff' }] },
	'../helpers/hotkeys': { shortcutsBlocked: () => !!(mockTimer.timeStartedAt || mockTimer.inInspection) },
	'../../../util/hooks/useExclusiveDropdown': { __esModule: true, default: () => [isOpen, setOpen] },
};

function loadPicker(): (props: any) => any {
	const source = fs.readFileSync(path.join(__dirname, '../BucketPicker.tsx'), 'utf8');
	const { outputText } = ts.transpileModule(source, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true },
	});
	const load = (id: string) =>
		STUBS[id] ?? (id.endsWith('.scss') ? {} : require(id.startsWith('.') ? path.join(__dirname, '..', id) : id));
	const exports: any = {};
	new Function('require', 'exports', outputText)(load, exports);
	return exports.default;
}
const BucketPicker = loadPicker();

/** Every element under `node`, in order. */
function elements(node: any): any[] {
	if (Array.isArray(node)) return node.flatMap(elements);
	if (!node?.props) return [];
	return [node, ...elements(node.props.children)];
}
function textOf(node: any): string {
	if (Array.isArray(node)) return node.map(textOf).join('');
	return typeof node === 'string' ? node : node?.props ? textOf(node.props.children) : '';
}

let bucket: { cubeType: string | null; subset: string | null } = { cubeType: 'wca', subset: '333' };
const onTopColorChange = jest.fn();
/** Draws the picker until nothing is left to update, and reads what is on it. */
function draw(more: Record<string, unknown> = {}) {
	let tree: any;
	do {
		effects = [];
		slot = 0;
		tree = BucketPicker({ ...bucket, onChange, topColor: 'U', ...more });
		const content = elements(tree).find((e) => e.type === Content);
		content.props.ref.current = panel;
		effects.forEach((run) => run());
	} while (effects.length);

	const all = elements(tree);
	const content = all.find((e) => e.type === Content);
	const rows = elements(content).filter((e) => e.props.role === 'menuitemradio');
	const cubes = rows.filter((r) => /row--cube/.test(r.props.className));
	const types = rows.filter((r) => !cubes.includes(r));
	const find = (list: any[], name: string) => list.find((r) => textOf(r) === name || r.key === name);
	return {
		root: tree,
		trigger: all.find((e) => /trigger/.test(e.props.className ?? '')),
		content,
		button: all.find((e) => e.props['aria-haspopup'] || /trigger/.test(e.props.className ?? '')).props['aria-label'],
		cube: (id: string) => find(cubes, id).props.onClick(),
		type: (id: string) => find(types, id).props.onClick(),
		types: types.map((r) => r.key),
		markedCube: cubes.filter((r) => r.props['aria-checked']).map((r) => r.key),
		markedType: types.filter((r) => r.props['aria-checked']).map((r) => r.key),
		colors: elements(content).filter((e) => 'aria-pressed' in e.props).length,
	};
}

const g = global as any;
beforeEach(() => {
	jest.clearAllMocks();
	slots = [];
	isOpen = true;
	bucket = { cubeType: 'wca', subset: '333' };
	g.document = { activeElement: null };
	g.window = { addEventListener: jest.fn(), removeEventListener: jest.fn(), matchMedia: () => ({ matches: true }) };
});
afterAll(() => {
	delete g.document;
	delete g.window;
});

/** Someone looking for a scramble type clicks through the cubes: nothing changes until they pick one. */
describe('a click on a cube', () => {
	it('only shows the scramble types of that cube, none of them selected', () => {
		const { button } = draw();
		draw().cube('333cfop');

		const after = draw();
		expect(onChange).not.toHaveBeenCalled();
		expect(setOpen).not.toHaveBeenCalled();
		expect(after.button).toBe(button);
		expect(after.types).toEqual(expect.arrayContaining(['pll', 'oll', 'coll']));
		expect(after.markedCube).toEqual(['333cfop']);
		expect(after.markedType).toEqual([]);
	});

	it('back on the selected cube shows its selected type again', () => {
		draw().cube('333cfop');
		draw().cube('wca');
		expect(draw().markedType).toEqual(['333']);
		expect(onChange).not.toHaveBeenCalled();
	});

	it('is applied with the scramble type, and the panel closes', () => {
		draw().cube('333cfop');
		draw().type('coll');
		expect(onChange.mock.calls).toEqual([['333cfop', 'coll']]);
		expect(setOpen).toHaveBeenLastCalledWith(false);
	});

	it('leaves the scramble type to pick also for the first one and for a cube with one type', () => {
		draw().cube('444');
		draw().type('default');
		expect(onChange.mock.calls).toEqual([['444', null]]);

		onChange.mockClear();
		isOpen = true;
		const one = { cubeTypes: ['wca', 'clock'], subsetsOf: (type: string) => [{ id: type === 'wca' ? '333' : '', label: 'X' }] };
		draw(one).cube('clock');
		expect(onChange).not.toHaveBeenCalled();
		draw(one).type('default');
		expect(onChange.mock.calls).toEqual([['clock', null]]);
	});

	it('is applied at once when the cube has no scramble types', () => {
		draw().cube('other');
		expect(onChange.mock.calls).toEqual([['other', null]]);
		expect(setOpen).toHaveBeenLastCalledWith(false);
	});

	it('is forgotten when the panel closes without a choice', () => {
		draw().cube('333cfop');
		isOpen = false;
		draw();
		isOpen = true;
		const again = draw();
		expect(again.markedCube).toEqual(['wca']);
		expect(again.markedType).toEqual(['333']);
		expect(onChange).not.toHaveBeenCalled();
	});

	it('hides the top colour while another cube is looked at', () => {
		bucket = { cubeType: '333cfop', subset: 'pll' };
		expect(draw({ onTopColorChange }).colors).toBe(1);
		draw({ onTopColorChange }).cube('444');
		expect(draw({ onTopColorChange }).colors).toBe(0);
	});

	it('gives way to a cube picked with a shortcut meanwhile', () => {
		draw().cube('333cfop');
		draw();
		bucket = { cubeType: '444', subset: null };
		expect(draw().markedCube).toEqual(['444']);
	});
});

/**
 * Keys pressed in the open cube panel. The timer listens on window: from a row of the panel "2"
 * gave the last solve a +2, Backspace deleted it and Ctrl+Backspace emptied the session.
 */
function press(key: string, more: Record<string, unknown> = {}, query = '') {
	const event = {
		key,
		altKey: false,
		ctrlKey: false,
		metaKey: false,
		target: { tagName: 'BUTTON' },
		nativeEvent: { isComposing: false },
		preventDefault: jest.fn(),
		stopPropagation: jest.fn(),
		...more,
	};
	if (query) {
		const input = elements(draw().content).find((e) => e.type === 'input');
		input.props.onChange({ target: { value: query } });
	}
	draw().content.props.onKeyDown(event);
	return { reachesTimer: !event.stopPropagation.mock.calls.length, toSearch: searchBox.focus.mock.calls.length > 0 };
}

describe('keys in the open panel', () => {
	it.each(['2', 'd', '1', '3', 'i', 'x', 'Backspace'])('%s on a row is typed into the search box', (key) => {
		expect(press(key)).toEqual({ reachesTimer: false, toSearch: true });
	});

	it.each([
		['ArrowLeft', {}],
		['ArrowRight', {}],
		['Backspace', { ctrlKey: true }],
		['Backspace', { altKey: true }],
		['z', { altKey: true }],
		['Ω', { altKey: true }],
		['2', { ctrlKey: true }],
		['2', { metaKey: true }],
	])('%s %j does not reach the timer', (key, more) => {
		expect(press(key, more).reachesTimer).toBe(false);
	});

	it.each([' ', 'Enter'])('"%s" still presses the row it is on', (key) => {
		expect(press(key)).toEqual({ reachesTimer: false, toSearch: false });
	});

	it('lets Escape and the Alt shortcuts through', () => {
		expect(press('Escape').reachesTimer).toBe(true);
		expect(press('Alt', { altKey: true }).reachesTimer).toBe(true);
		expect(press('2', { altKey: true })).toEqual({ reachesTimer: true, toSearch: false });
	});

	it('puts the focus in the panel on a tablet, where the search box is not focused', () => {
		draw().content.props.onOpenAutoFocus({ preventDefault: jest.fn() });
		expect(panel.focus).toHaveBeenCalled();
	});
});

describe('the button', () => {
	function space(timer: Record<string, unknown> = {}) {
		isOpen = false;
		mockTimer = timer;
		const e = { key: ' ', preventDefault: jest.fn() };
		draw().trigger.props.onKeyDown?.(e);
		return { opens: setOpen.mock.calls.some(([next]) => next), taken: e.preventDefault.mock.calls.length > 0 };
	}

	// spaceOwnedByControl leaves a press that was taken here to the button.
	it('opens the panel with Space instead of starting the timer', () => {
		expect(space()).toEqual({ opens: true, taken: true });
	});

	it.each([['a solve', { timeStartedAt: new Date() }], ['an inspection', { inInspection: true }]])('leaves Space to the timer during %s', (_, timer) => {
		expect(space(timer)).toEqual({ opens: false, taken: false });
	});

	it('writes no spaces into the empty search box while Space is still held', () => {
		const held = () => {
			const preventDefault = jest.fn();
			press(' ', { target: searchBox, preventDefault });
			return preventDefault.mock.calls.length > 0;
		};
		expect(held()).toBe(true);
		elements(draw().content).find((e) => e.type === 'input').props.onChange({ target: { value: 'roux' } });
		expect(held()).toBe(false);
	});

	it('keeps a press outside the open panel from the page under it', () => {
		expect(draw().root.props.modal).toBe(true);
	});
});

describe('Enter in the search box', () => {
	const inSearch = { target: searchBox };

	it('picks the first result', () => {
		press('Enter', inSearch, 'pll');
		expect(onChange).toHaveBeenCalledWith('333cfop', 'pll');
	});

	it('only ends the word while one is being composed (Japanese, Korean, Chinese)', () => {
		press('Enter', { ...inSearch, nativeEvent: { isComposing: true } }, 'pll');
		expect(onChange).not.toHaveBeenCalled();
	});
});
