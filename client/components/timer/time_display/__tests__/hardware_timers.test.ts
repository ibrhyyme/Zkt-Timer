import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { Subject } from 'rxjs';

/** The GAN and QiYi timer buttons, driven by the events their Bluetooth connection sends. */
const DISCONNECT = 0, RUNNING = 3, HANDS_ON = 6;
const ConnectTrigger = () => null;

let store: Record<string, any>;
let keys: { fn: (e: any) => void; capture: boolean }[];
let events: Subject<any>;
const startTimer = jest.fn(() => Object.assign(store, { solving: true, timeStartedAt: new Date() }));

function load(file: string) {
	const { outputText } = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true },
	});
	const react = {
		createElement: (type: any, props: any) => ({ type, props }),
		useContext: () => ({}),
		useEffect: (run: () => void) => void run(),
		useRef: (first: unknown) => ({ current: first }),
		useState: (first: unknown) => [first, () => undefined],
	};
	const connection = {
		connectGanTimer: async () => ({ events$: events, disconnect: () => events.next({ state: DISCONNECT }) }),
		connectQiyiTimer: async () => ({ events$: events, disconnect: () => events.next({ state: DISCONNECT }) }),
		GanTimerState: { DISCONNECT, RUNNING, HANDS_ON, GET_SET: 1, HANDS_OFF: 2, STOPPED: 4, IDLE: 5 },
		QiyiTimerState: { DISCONNECT, RUNNING, HANDS_ON, GET_SET: 1, HANDS_OFF: 2, STOPPED: 4, IDLE: 5, INSPECTION: 8 },
	};
	const stubs: Record<string, any> = {
		react: { __esModule: true, default: react, ...react },
		'react-redux': { useDispatch: () => () => undefined },
		'react-i18next': { useTranslation: () => ({ t: (key: string) => key }) },
		'../../common/ConnectTrigger': { __esModule: true, default: ConnectTrigger },
		'../../common/showBleConnectInfo': { showBleConnectInfo: async () => true },
		'../../../../util/platform': { isNative: () => false },
		'../../helpers/params': { setTimerParams: (params: any) => void Object.assign(store, params) },
		'../../../../util/store/getTimer': { getTimerStore: (key: string) => store[key] },
		'../../helpers/events': { startTimer, endTimer: jest.fn(), startInspection: jest.fn(), cancelInspection: jest.fn() },
		'./ganTimerConnection': connection,
		'./qiyiTimerConnection': connection,
	};
	const silent = new Proxy({ __esModule: true }, { get: (o: any, k) => (k in o ? o[k] : () => undefined) });
	const exports: any = {};
	new Function('require', 'exports', outputText)((id: string) => stubs[id] ?? silent, exports);
	return exports.default;
}

/** Puts the button on the page and connects. Returns what a click on it does. */
async function connect(file: string): Promise<() => Promise<void>> {
	const button = load(file)();
	expect(button.type).toBe(ConnectTrigger);
	await button.props.onClick();
	return button.props.onClick;
}

const g = global as any;
const before = { window: g.window, navigator: Object.getOwnPropertyDescriptor(g, 'navigator') };
beforeEach(() => {
	jest.clearAllMocks();
	keys = [];
	events = new Subject();
	store = { timeStartedAt: null, solving: false, spaceTimerStarted: 0, canStart: false };
	g.window = {
		addEventListener: (type: string, fn: any, capture = false) => void (type === 'keydown' && keys.push({ fn, capture })),
		removeEventListener: () => undefined,
	};
	Object.defineProperty(g, 'navigator', { configurable: true, value: { bluetooth: { getAvailability: async () => true } } });
});
afterAll(() => {
	g.window = before.window;
	if (before.navigator) Object.defineProperty(g, 'navigator', before.navigator);
	else delete g.navigator;
});

/** A connection lost with the hands on the pads never sends "hands off": the shortcuts stayed off. */
describe.each(['gantimer/GanTimer.tsx', 'qiyitimer/QiyiTimer.tsx'])('%s', (file) => {
	it('lets go of the hold when the connection drops', async () => {
		await connect(file);
		events.next({ state: HANDS_ON });
		store.canStart = true;
		expect(store.spaceTimerStarted).toBe(1);
		events.next({ state: DISCONNECT });
		expect(store).toMatchObject({ spaceTimerStarted: 0, canStart: false });
	});

	it('lets go of the hold when the button disconnects', async () => {
		const click = await connect(file);
		events.next({ state: HANDS_ON });
		await click();
		expect(store).toMatchObject({ spaceTimerStarted: 0, canStart: false });
	});

	it('leaves a running solve running', async () => {
		await connect(file);
		events.next({ state: RUNNING });
		const startedAt = store.timeStartedAt;
		events.next({ state: DISCONNECT });
		expect(startedAt).not.toBeNull();
		expect(store.timeStartedAt).toBe(startedAt);
	});
});

it('a solve given up with Escape is not started again by the QiYi timer', async () => {
	await connect('qiyitimer/QiyiTimer.tsx');
	events.next({ state: RUNNING });
	// The shortcut library may take Escape on the document, so only the capture phase is sure to run.
	keys.filter((k) => k.capture).forEach((k) => k.fn({ key: 'Escape' }));
	Object.assign(store, { solving: false, timeStartedAt: null });
	events.next({ state: RUNNING });
	expect(startTimer).toHaveBeenCalledTimes(1);
});
