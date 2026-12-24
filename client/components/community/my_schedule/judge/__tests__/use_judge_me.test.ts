import * as React from 'react';
import {createRoot} from 'react-dom/client';

/** The judge's cards on screen: an answer asked for earlier never undoes a newer one. */

const mockAsk = jest.fn();
jest.mock('../../../../../util/judge-api', () => ({
	fetchJudgeMe: (...args: any[]) => mockAsk(...args),
	toJudgeError: (e: any) => e,
}));
jest.mock('../../../../../util/judge-outbox-device', () => ({getJudgeOutbox: () => null}));
jest.mock('../../../../../util/judge-session', () => ({
	peekJudgeMe: () => null,
	rememberJudgeMe: (...args: any[]) => mockRemember(...args),
}));
jest.mock('../../../competition-cache', () => ({markHydrated: () => {}}));
const mockRemember = jest.fn();

import {useJudgeMe} from '../useJudgeMe';

const g = global as any;
const act = (f: () => any): Promise<void> =>
	(React as any).act(async () => {
		await f();
	});

function element(): any {
	const doc: any = {nodeType: 9, nodeName: '#document', addEventListener() {}, removeEventListener() {}, activeElement: null, defaultView: {HTMLIFrameElement: class {}}};
	return {nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: doc, addEventListener() {}, removeEventListener() {}, textContent: '', firstChild: null, lastChild: null};
}

const withTimes = (...values: (number | null)[]): any => ({
	linked: true,
	enabled: true,
	cards: [{cardId: 'k', attempts: values.map((value, i) => ({no: i + 1, value}))}],
});
const times = () => (hook.me as any)?.cards[0]?.attempts.map((a: any) => a.value) ?? null;

let hook: ReturnType<typeof useJudgeMe>;
let root: ReturnType<typeof createRoot>;
let answers: ((me: any) => Promise<void>)[];
const Host = () => {
	hook = useJudgeMe('zkt-test', 'u1');
	return null;
};
const saved = ['window', 'IS_REACT_ACT_ENVIRONMENT'].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const);

beforeEach(async () => {
	Object.defineProperty(g, 'window', {value: {addEventListener() {}, removeEventListener() {}}, configurable: true, writable: true});
	Object.defineProperty(g, 'IS_REACT_ACT_ENVIRONMENT', {value: true, configurable: true, writable: true});
	answers = [];
	mockRemember.mockReset();
	mockAsk.mockReset();
	mockAsk.mockImplementation(() => new Promise((resolve) => answers.push((me) => act(() => resolve(me)))));
	root = createRoot(element());
	await act(() => root.render(React.createElement(Host)));
	await answers[0](withTimes(null, null));
});
afterEach(async () => {
	await act(() => root.unmount());
	for (const [k, d] of saved) {
		if (d) Object.defineProperty(g, k, d);
		else delete g[k];
	}
});

it('keeps a delivered time when a poll asked for before it answers after it', async () => {
	await act(() => void hook.refresh());
	// The site took the time meanwhile; its answer carried the card.
	await act(() => {
		hook.setMe(withTimes(1234, null));
		void hook.refresh();
	});
	mockRemember.mockClear();
	await answers[1](withTimes(null, null));
	expect(times()).toEqual([1234, null]);
	expect(mockRemember).not.toHaveBeenCalled();

	await answers[2](withTimes(1234, null));
	expect(times()).toEqual([1234, null]);
	expect(mockRemember).toHaveBeenCalledTimes(1);
});

it('keeps a card that was just approved when an older poll answers without it', async () => {
	await act(() => void hook.refresh());
	await act(() => hook.setMe(withTimes(null, null)));
	await answers[1]({linked: true, enabled: true, cards: []});
	expect((hook.me as any).cards).toHaveLength(1);
});

it('takes what the site says when nothing changed here meanwhile', async () => {
	await act(() => void hook.refresh());
	await answers[1](withTimes(1500, null));
	expect(times()).toEqual([1500, null]);
});
