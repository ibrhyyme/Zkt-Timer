import {readFileSync} from 'fs';
import {join} from 'path';
import {runInNewContext} from 'vm';

/** Which requests public/sw.js takes over. Video must reach the server: Safari insists on a 206. */
function takesOver(path: string): boolean {
	const listeners: Record<string, (e: any) => void> = {};
	runInNewContext(readFileSync(join(__dirname, '../../../public/sw.js'), 'utf8'), {
		self: {location: {origin: 'https://zkt.test'}, addEventListener: (type: string, fn: any) => (listeners[type] = fn)},
		caches: {match: async () => new Response('cached')},
		fetch: async () => new Response('fresh'),
		URL,
		Response,
		console,
	});
	const respondWith = jest.fn();
	listeners.fetch({request: {url: `https://zkt.test${path}`, method: 'GET', mode: 'no-cors'}, respondWith});
	return respondWith.mock.calls.length > 0;
}

describe('service worker', () => {
	it.each(['/public/uploads/announcements/abc.mp4', '/public/pro/clip.mp4'])('leaves %s to the browser', (path) => {
		expect(takesOver(path)).toBe(false);
	});

	it.each(['/public/images/zkt-logo.png', '/public/uploads/profiles/abc.png'])('still caches %s', (path) => {
		expect(takesOver(path)).toBe(true);
	});
});
