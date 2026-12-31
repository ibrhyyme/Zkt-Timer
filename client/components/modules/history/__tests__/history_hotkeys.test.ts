import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

/**
 * 1, 2, 3 and Alt+Z work on the last solve of the list on screen. react-hotkeys keeps the handlers
 * of the render it was mounted with, so after a change of cube they reached the previous list:
 * Alt+Z on 5x5 deleted the last 2x2 solve, which nobody could see.
 */
type TestSolve = { id: string; session_id: string; cube_type: string };

let mockSolves: TestSolve[] = [];
let mockModals: string[] = [];
const mockDone = jest.fn();

const fetchSolves = (filter: Record<string, string>) =>
	mockSolves.filter((s: any) => Object.keys(filter).every((key) => s[key] === filter[key]));
const record = (action: string) => (solve: TestSolve | null) => mockDone(action, solve ? solve.id : null);

const refs: { current: unknown }[] = [];
let refIndex = 0;
const noHook = () => undefined as any;
const STUBS: Record<string, any> = {
	// One component drawn again and again: only the refs have to outlive a render.
	react: {
		createElement: (type: any, props: any) => ({ type, props }),
		memo: (component: any) => component,
		useMemo: (make: () => unknown) => make(),
		useCallback: (fn: unknown) => fn,
		useEffect: noHook,
		useLayoutEffect: noHook,
		useRef: (first: unknown) => (refs[refIndex++] ??= { current: first }),
	},
	'react-hotkeys': { GlobalHotKeys: 'GlobalHotKeys' },
	'react-i18next': { useTranslation: () => ({ t: (key: string) => key }) },
	'react-redux': { useDispatch: noHook },
	'../../../db/solves/query': { fetchSolves, fetchLastSolve: (filter: any) => fetchSolves(filter).pop() ?? null },
	'../../../db/solves/operations': { setOkSolveDb: record('ok'), togglePlusTwoSolveDb: record('+2'), toggleDnfSolveDb: record('dnf') },
	'../../../db/solves/update': { deleteSolveDb: record('delete') },
	'../../../lib/warmup/store': { isWarmupActive: () => false },
	'../../../util/hooks/useSolveDb': { useSolveDb: () => 1 },
	'../../../util/hooks/useGeneral': { useGeneral: (key: string) => (key === 'modals' ? mockModals : false) },
	'../../../util/hooks/useSettings': { useSettings: () => 'off' },
	'./history_columns': { sanitizeHistoryColumns: (): number[] => [], historyColumnLabel: noHook },
	'./newest_arrival': { detectNewestArrival: () => ({}) },
};

function loadHistory(): (props: any) => any {
	const source = fs.readFileSync(path.join(__dirname, '../History.tsx'), 'utf8');
	const { outputText } = ts.transpileModule(source, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true },
	});
	const load = (id: string) => STUBS[id] ?? (/rolling_average|history_grid|timer\/hotkeys/.test(id) ? require(path.join(__dirname, '..', id)) : {});
	const exports: any = {};
	new Function('require', 'exports', outputText)(load, exports);
	return exports.default;
}
const History = loadHistory();

/** Draws the list. Its keys answer with what the first drawing handed to react-hotkeys. */
let mounted: Record<string, () => void> | null = null;
function draw(filterOptions: Record<string, string>, hotKeysEnabled = true) {
	refIndex = 0;
	const element = History({ filterOptions, hotKeysEnabled });
	if (element.type !== 'GlobalHotKeys') mounted = null;
	else mounted ??= element.props.handlers;
}
function pressAll() {
	mockDone.mockClear();
	for (const key of ['TOGGLE_OK', 'TOGGLE_PLUS_TWO', 'TOGGLE_DNF', 'DELETE_LAST_TIME']) mounted?.[key]();
	return mockDone.mock.calls;
}
const allOn = (id: string) => [['ok', id], ['+2', id], ['dnf', id], ['delete', id]];

beforeEach(() => {
	refs.length = 0;
	mounted = null;
	mockModals = [];
	mockSolves = [
		{ id: 'a-222', session_id: 'a', cube_type: '222' },
		{ id: 'a-555', session_id: 'a', cube_type: '555' },
		{ id: 'b-222', session_id: 'b', cube_type: '222' },
	];
});

describe('shortcuts of the solve list', () => {
	it('change the last solve of the list', () => {
		draw({ session_id: 'a', cube_type: '222' });
		expect(pressAll()).toEqual(allOn('a-222'));
	});

	it('follow a change of cube', () => {
		draw({ session_id: 'a', cube_type: '222' });
		draw({ session_id: 'a', cube_type: '555' });
		expect(pressAll()).toEqual(allOn('a-555'));
	});

	it('follow a change of session', () => {
		draw({ session_id: 'a', cube_type: '222' });
		draw({ session_id: 'b', cube_type: '222' });
		expect(pressAll()).toEqual(allOn('b-222'));
	});

	it('do nothing while a window is open, and work again after it', () => {
		draw({ session_id: 'a', cube_type: '222' });
		mockModals = ['window'];
		draw({ session_id: 'a', cube_type: '222' });
		expect(pressAll()).toEqual([]);
		mockModals = [];
		draw({ session_id: 'a', cube_type: '222' });
		expect(pressAll()).toEqual(allOn('a-222'));
	});

	it('do nothing once they are switched off', () => {
		draw({ session_id: 'a', cube_type: '222' });
		draw({ session_id: 'a', cube_type: '222' }, false);
		expect(pressAll()).toEqual([]);
	});

	it('do nothing on an empty list', () => {
		draw({ session_id: 'a', cube_type: '222' });
		draw({ session_id: 'a', cube_type: '444' });
		expect(pressAll()).toEqual([]);
	});
});
