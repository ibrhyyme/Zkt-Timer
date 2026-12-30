const mockNative = jest.fn(() => false);
const mockBrowser = jest.fn();
jest.mock('../platform', () => ({isNative: () => mockNative()}));
jest.mock('../external-link', () => ({openInAppBrowser: (url: string) => mockBrowser(url)}));

import {openRoute, setRoutePaths} from '../open_route';

const g = global as any;
const push = jest.fn();

beforeEach(() => {
	push.mockReset();
	mockBrowser.mockReset();
	mockNative.mockReturnValue(false);
	g.window = {location: {href: 'start', origin: 'https://zkt.test'}};
	setRoutePaths(['/', '/help', '/trainer/algorithms/:category']);
});

afterEach(() => {
	delete g.window;
});

describe('openRoute', () => {
	it.each(['/', '/help', '/help?x=1#y', '/trainer/algorithms/pll'])('moves inside the app to %s', (path) => {
		openRoute(path, push);
		expect(push).toHaveBeenCalledWith(path);
		expect(g.window.location.href).toBe('start');
	});

	it.each(['/new-page', '/help/deeper'])('loads %s from the server, after the pending request', async (path) => {
		let finish: () => void;
		openRoute(path, push, new Promise<void>((resolve) => (finish = resolve)));
		await Promise.resolve();
		expect(g.window.location.href).toBe('start');
		finish();
		await new Promise((resolve) => setImmediate(resolve));
		expect(g.window.location.href).toBe(path);
		expect(push).not.toHaveBeenCalled();
	});

	it('opens an unknown page of the site in the browser from the app, whose own shell is as old', () => {
		mockNative.mockReturnValue(true);
		openRoute('/new-page?x=1', push);
		expect(mockBrowser).toHaveBeenCalledWith('https://zktimer.app/new-page?x=1');
		expect(push).not.toHaveBeenCalled();
	});
});
