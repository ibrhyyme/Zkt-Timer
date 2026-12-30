import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {Provider} from 'react-redux';
import {Router} from 'react-router-dom';
import {createMemoryHistory} from 'history';
import {applyMiddleware, combineReducers, createStore} from 'redux';
import {thunk} from 'redux-thunk';
import general from '../../../reducers/general';
import timer from '../../../reducers/timer';
import {closeModal, openModal} from '../../../actions/general';
import {setStore} from '../../store';

/** When the window opens over the reader's screen, and when it counts as read. */

const mockViewed = jest.fn();
jest.mock('../../../util/announcements', () => ({markAnnouncementViewed: (id: string) => mockViewed(id)}));
jest.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));
// Only its content is out of the way; opening goes through the real list of modals.
jest.mock('../AnnouncementModal', () => ({
	announcementModal: (announcements: any[], _t: any, options: any) => ({
		type: 'OPEN_MODAL',
		payload: {createdAt: 1, options: {}, body: {announcement: true, announcements, options}},
	}),
}));

import AnnouncementCarousel from '../AnnouncementCarousel';

const g = global as any;
const onClose = jest.fn();
let store: any;
let history: ReturnType<typeof createMemoryHistory>;
let root: ReturnType<typeof createRoot>;

// React needs an element to mount into; the component draws nothing in it.
function element(): any {
	const doc: any = {nodeType: 9, nodeName: '#document', addEventListener() {}, removeEventListener() {}, activeElement: null, defaultView: {HTMLIFrameElement: class {}}};
	return {nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: doc, addEventListener() {}, removeEventListener() {}, textContent: '', firstChild: null, lastChild: null};
}

const act = (run: () => void) => (React as any).act(async () => run());
const pass = (ms: number) => act(() => jest.advanceTimersByTime(ms));
const setTimer = (params: any) => act(() => store.dispatch({type: 'SET_TIMER_PARAM', payload: {params}}));
const announcementWindow = () => store.getState().general.modals.find((modal: any) => modal.body.announcement);

function mount(path = '/') {
	history = createMemoryHistory({initialEntries: [path]});
	const carousel = React.createElement(AnnouncementCarousel, {announcements: [{id: 'a'}, {id: 'b'}] as any, onClose});
	const router = React.createElement(Router as any, {history}, carousel);
	return act(() => root.render(React.createElement(Provider, {store, children: router} as any)));
}

beforeEach(() => {
	// Node's own performance object is read-only.
	jest.useFakeTimers({doNotFake: ['performance']} as any);
	g.window = g.window || {};
	g.IS_REACT_ACT_ENVIRONMENT = true;
	mockViewed.mockReset().mockResolvedValue(undefined);
	onClose.mockReset();
	store = createStore(combineReducers({general, timer} as any), applyMiddleware(thunk) as any);
	setStore(store);
	root = createRoot(element());
});

afterEach(async () => {
	await act(() => root.unmount());
	jest.useRealTimers();
	delete g.window;
});

describe('opening', () => {
	it('opens once on an idle page', async () => {
		await mount();
		await pass(5000);
		expect(announcementWindow()).toBeTruthy();
		expect(store.getState().general.modals).toHaveLength(1);
		expect(mockViewed).not.toHaveBeenCalled();
	});

	it.each([
		['a running solve', {timeStartedAt: new Date(0)}, {timeStartedAt: null}],
		['inspection', {inInspection: true}, {inInspection: false}],
		['a held Space', {spaceTimerStarted: 5}, {spaceTimerStarted: 0}],
		['hands on a wired timer', {canStart: true}, {canStart: false}],
		['a scrambled smart cube', {smartCanStart: true}, {smartCanStart: false}],
		['an armed virtual cube', {virtualArmed: true}, {virtualArmed: false}],
	])('waits for %s to end', async (_name, busy, idle) => {
		await setTimer(busy);
		await mount();
		await pass(60_000);
		expect(announcementWindow()).toBeUndefined();
		await setTimer(idle);
		expect(announcementWindow()).toBeUndefined();
		await pass(1000);
		expect(announcementWindow()).toBeTruthy();
	});

	it('does not slip in between a press, the inspection and the solve', async () => {
		await mount();
		for (const [busy, idle] of [
			[{spaceTimerStarted: 5}, {spaceTimerStarted: 0}],
			[{inInspection: true}, {inInspection: false}],
			[{timeStartedAt: new Date(0)}, {timeStartedAt: null}],
		]) {
			await pass(900);
			await setTimer(busy);
			await pass(3000);
			await setTimer(idle);
		}
		expect(announcementWindow()).toBeUndefined();
	});

	it('waits for another window, which then closes only itself', async () => {
		await act(() => store.dispatch(openModal('bluetooth search')));
		await mount();
		await pass(60_000);
		expect(announcementWindow()).toBeUndefined();

		// The connection manager closes the newest window when the cube is found.
		await act(() => store.dispatch(closeModal()));
		await pass(1000);
		expect(announcementWindow()).toBeTruthy();
		expect(mockViewed).not.toHaveBeenCalled();
	});

	it.each(['/rooms/abc', '/battle', '/battle/online', '/duel/x', '/trainer/algorithms/train', '/trainer/oll-to-pll'])(
		'waits on %s, which keeps its own clock',
		async (path) => {
			await mount(path);
			await pass(60_000);
			expect(announcementWindow()).toBeUndefined();
			await act(() => history.push('/stats'));
			await pass(1000);
			expect(announcementWindow()).toBeTruthy();
		}
	);
});

describe('marking as read', () => {
	it('marks the one on screen when the window closes', async () => {
		await mount();
		await pass(1000);
		await act(() => store.dispatch(closeModal()));
		expect(mockViewed.mock.calls).toEqual([['a']]);
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('marks it when a page outside the app shell takes the component away', async () => {
		await mount();
		await pass(1000);
		// The details button: the window closes and the page changes in the same turn.
		await act(() => {
			store.dispatch(closeModal());
			root.unmount();
		});
		expect(mockViewed.mock.calls).toEqual([['a']]);
		root = createRoot(element());
	});

	it('marks each one once, whichever ways of leaving report it', async () => {
		await mount();
		await pass(1000);
		const {onShow, onOpenTarget} = announcementWindow().body.options;
		await act(() => onShow({id: 'b'}));
		await act(() => {
			void onOpenTarget();
			store.dispatch(closeModal());
		});
		expect(mockViewed.mock.calls).toEqual([['a'], ['b']]);
	});

	it('marks nothing that never came on screen', async () => {
		await setTimer({timeStartedAt: new Date(0)});
		await mount();
		await pass(5000);
		await act(() => root.unmount());
		expect(mockViewed).not.toHaveBeenCalled();
		root = createRoot(element());
	});
});
