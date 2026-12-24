import * as React from 'react';
import {createRoot} from 'react-dom/client';
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

/** The judge's card and the organisers' panel as they are drawn, on a DOM just big enough for React. */

const mockSendCard = jest.fn();
const mockBoard = jest.fn();
jest.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));
jest.mock('react-router-dom', () => ({useHistory: () => ({push() {}})}));
jest.mock('../../../../common/button/Button', () => ({
	__esModule: true,
	default: ({text, onClick}: any) => mockCreate('button', {onClick}, text),
	CommonType: {},
}));
jest.mock('../../../../common/icon_button/IconButton', () => ({__esModule: true, default: () => null}));
jest.mock('../../../../common/account_required/AccountRequired', () => ({__esModule: true, default: () => null}));
jest.mock('../../../../common/action_menu/ActionMenu', () => ({useActionMenu: () => ({open() {}, element: null}), anchorOf: () => ({})}));
jest.mock('../../../../../util/hooks/useMe', () => ({useMe: () => mockMe}));
jest.mock('../../../../../util/hooks/useKeyboardInset', () => ({useKeyboardInset: () => 0}));
jest.mock('../../../../../util/native-plugins', () => ({allowScreenSleep() {}, keepScreenAwake() {}}));
jest.mock('../../../../../util/judge-outbox-device', () => ({getJudgeOutbox: () => ({sendCard: mockSendCard, noticeRead() {}})}));
jest.mock('../../../../../util/judge-session', () => ({judgePath: () => ''}));
jest.mock('../../../../../util/judge-api', () => ({
	fetchJudgeBoard: (...args: any[]) => mockBoard(...args),
	judgeErrorKey: (code: string) => `error_${code}`,
	toJudgeError: (e: any) => e,
	untilAnswered: (ask: any, done: any) => {
		void ask().then(done);
		return () => {};
	},
}));
jest.mock('../../shared', () => ({b: () => '', formatWcaTime: String, localEventName: () => ''}));
jest.mock('../JudgePermitSheet', () => ({__esModule: true, default: () => null}));
jest.mock('../JudgeRoundChooser', () => ({__esModule: true, default: () => null}));
jest.mock('../JudgeScanner', () => ({__esModule: true, default: () => null}));
const mockCreate = React.createElement;
const mockMe = {id: 'u1'};

import JudgeCard from '../JudgeCard';

// Jest here cannot load a stylesheet, so the panel is compiled with its own import left out.
function loadStaffPanel(): React.FC<{competitionId: string}> {
	const source = fs.readFileSync(path.join(__dirname, '../JudgeStaffPanel.tsx'), 'utf8');
	const {outputText} = ts.transpileModule(source, {
		compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true},
	});
	const exports: any = {};
	const load = (id: string) => (id.endsWith('.scss') ? {} : require(id.startsWith('.') ? path.join(__dirname, '..', id) : id));
	new Function('require', 'exports', outputText)(load, exports);
	return exports.default;
}
const JudgeStaffPanel = loadStaffPanel();

class Node {
	childNodes: Node[] = [];
	parentNode: Node | null = null;
	style: any = {setProperty() {}};
	text = '';
	value = '';
	namespaceURI = 'http://www.w3.org/1999/xhtml';
	constructor(public nodeName: string, public nodeType: number, public ownerDocument: any) {}
	get tagName() {
		return this.nodeName;
	}
	get firstChild() {
		return this.childNodes[0] || null;
	}
	get lastChild() {
		return this.childNodes[this.childNodes.length - 1] || null;
	}
	get textContent(): string {
		return this.text + this.childNodes.map((c) => c.textContent).join(' ');
	}
	set textContent(value: string) {
		this.childNodes = [];
		this.text = value;
	}
	set nodeValue(value: string) {
		this.text = value;
	}
	appendChild(child: Node) {
		return this.insertBefore(child, null);
	}
	insertBefore(child: Node, before: Node | null) {
		child.parentNode?.removeChild(child);
		child.parentNode = this;
		this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, child);
		return child;
	}
	removeChild(child: Node) {
		this.childNodes.splice(this.childNodes.indexOf(child), 1);
		child.parentNode = null;
		return child;
	}
	setAttribute() {}
	removeAttribute() {}
	addEventListener() {}
	removeEventListener() {}
	focus() {}
	blur() {}
	all(): Node[] {
		return this.childNodes.flatMap((c) => [c, ...c.all()]);
	}
}

const g = global as any;
const act = (f: () => any): Promise<void> =>
	(React as any).act(async () => {
		await f();
	});
const saved = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT', 'localStorage'].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const);
const put = (k: string, value: any) => Object.defineProperty(g, k, {value, configurable: true, writable: true});

let screen: Node;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
	const doc: any = {nodeType: 9, nodeName: '#document', addEventListener() {}, removeEventListener() {}, activeElement: null, hidden: false};
	doc.createElement = (name: string) => new Node(name.toUpperCase(), 1, doc);
	doc.createElementNS = (_: string, name: string) => new Node(name, 1, doc);
	doc.createTextNode = (text: string) => Object.assign(new Node('#text', 3, doc), {text});
	doc.defaultView = {HTMLIFrameElement: class {}};
	put('window', {addEventListener() {}, removeEventListener() {}, document: doc, HTMLIFrameElement: class {}});
	put('document', doc);
	put('localStorage', {getItem: () => null, setItem() {}});
	put('IS_REACT_ACT_ENVIRONMENT', true);
	mockSendCard.mockReset();
	mockBoard.mockReset();
	screen = new Node('DIV', 1, doc);
	root = createRoot(screen as any);
});
afterEach(async () => {
	await act(() => root.unmount());
	jest.useRealTimers();
	for (const [k, d] of saved) {
		if (d) Object.defineProperty(g, k, d);
		else delete g[k];
	}
});

const propsOf = (node: Node): any => (node as any)[Object.keys(node).find((k) => k.startsWith('__reactProps$'))!];
const has = (key: string) => screen.textContent.includes(key);
const tap = (key: string) => act(() => propsOf(screen.all().filter((n) => n.nodeName === 'BUTTON' && n.textContent.includes(key)).pop()!).onClick());
const type = (text: string) => act(() => propsOf(screen.all().find((n) => n.nodeName === 'INPUT')!).onChange({target: {value: text}}));

const card = (over = {}): any => ({
	grantId: 'g1',
	cardId: 'c1',
	round: {id: 'r1', eventId: '333', roundNumber: 1, format: 'AO5', status: 'ACTIVE', attemptCount: 5, timeLimitCs: null, cutoffCs: null, cutoffAttempts: null},
	group: null,
	chance: 1,
	competitor: {key: 'k', name: 'Ayşe'},
	station: 1,
	judgeName: 'Hakem',
	cardStatus: 'OPEN',
	noShow: false,
	attempts: Array.from({length: 5}, (_, i) => ({no: i + 1, value: null, extra: false, state: 'empty'})),
	permits: [],
	...over,
});
const entry = (over = {}): any => ({submissionId: 's1', cardId: 'c1', userId: 'u1', kind: 'ATTEMPT', attemptNo: 1, value: 1234, permit: null, deviceSeq: 1, state: 'pending', ...over});
const show = (c: any, items: any[] = [], notices: any[] = []) =>
	act(() =>
		root.render(
			React.createElement(JudgeCard, {
				competitionId: 'zkt-x',
				userId: 'u1',
				card: c,
				outbox: {items, notices, paused: null, offline: false},
				onEnd: async () => {},
				onBack() {},
				onRefresh: async () => null,
			})
		)
	);
const SEND = 'zkt_comp.judge_send';
const END = 'zkt_comp.judge_end_short';

describe('"Gelmedi" pressed by mistake', () => {
	it.each([
		['on the card', card({noShow: true}), []],
		['still on the phone', card(), [entry({kind: 'NO_SHOW', attemptNo: null, value: null})]],
	])('%s: a typed time gets its Gönder, an empty field keeps Sonlandır', async (_, c, items) => {
		await show(c, items);
		expect([has(SEND), has(END)]).toEqual([false, true]);
		await type('1234');
		expect([has(SEND), has(END)]).toEqual([true, false]);
		await type('');
		expect([has(SEND), has(END)]).toEqual([false, true]);
	});

	it('the time waiting behind it lifts the mark at once', async () => {
		await show(card({noShow: true}), [entry({kind: 'NO_SHOW', attemptNo: null, value: null}), entry({submissionId: 's2', deviceSeq: 2})]);
		expect([has('zkt_comp.judge_no_show_marked'), has(SEND), has(END)]).toEqual([false, true, false]);
	});
});

describe('ending with a time still on the phone', () => {
	it('"no connection" goes once the time has gone', async () => {
		mockSendCard.mockResolvedValue('waiting');
		await show(card(), [entry()]);
		await tap('zkt_comp.judge_end');
		await tap('zkt_comp.judge_end');
		expect(has('error_NETWORK')).toBe(true);
		await show(card(), [entry({tries: 1})]);
		expect(has('error_NETWORK')).toBe(true);
		await show(card(), []);
		expect(has('error_NETWORK')).toBe(false);
	});
});

it('a refused time is named on a line another phone filled', async () => {
	const slots = card().attempts;
	slots[0] = {no: 1, value: 1500, extra: false, state: 'sent'};
	await show(card({attempts: slots}), [], [
		{submissionId: 'n1', userId: 'u1', competitionId: 'zkt-x', cardId: 'c1', kind: 'ATTEMPT', attemptNo: 1, value: 1234, permit: null, outcome: 'REJECTED_SENT', at: 0},
	]);
	expect(has('zkt_comp.judge_refused_rejected_sent')).toBe(true);
	expect([has('15.00'), has('12.34')]).toEqual([true, true]);
});

it('the panel closes when the site no longer lets this member approve', async () => {
	jest.useFakeTimers({doNotFake: ['performance']} as any);
	const round = {id: 'r1', status: 'ACTIVE', attemptCount: 5};
	const answer = {canApprove: true, rounds: [round], round, groups: [{id: 'g', number: 1, chance: 1, judges: [], competitors: [{key: 'k', name: 'Ayşe', card: null}]}]};
	mockBoard.mockResolvedValue(answer);
	await act(() => root.render(React.createElement(JudgeStaffPanel, {competitionId: 'zkt-x'})));
	expect(has('Ayşe')).toBe(true);
	mockBoard.mockResolvedValue({...answer, canApprove: false});
	await act(() => jest.advanceTimersByTime(10000));
	expect([has('Ayşe'), has('zkt_comp.judge_approve_no_permission')]).toEqual([false, true]);
});
