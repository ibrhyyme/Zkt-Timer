import { onNewLinkToken, readLinkToken } from '../phone/link_token';

const A = 'a'.repeat(22);
const B = 'B-_9'.padEnd(22, 'b');

describe('the token of the camera link page', () => {
	const saved = Object.getOwnPropertyDescriptor(global, 'window');
	let page: EventTarget & { location: { hash: string } };
	const open = (hash: string) => {
		page.location.hash = hash;
		page.dispatchEvent(new Event('hashchange'));
	};

	beforeEach(() => {
		page = Object.assign(new EventTarget(), { location: { hash: '#' + A } });
		Object.defineProperty(global, 'window', { value: page, configurable: true });
	});
	afterEach(() => {
		if (saved) Object.defineProperty(global, 'window', saved);
		else delete (global as any).window;
	});

	it('is read from the part after the #, and only in its own shape', () => {
		expect(readLinkToken()).toBe(A);
		for (const hash of ['', '#', '#' + A + 'x', '#' + A.slice(1) + '!']) {
			page.location.hash = hash;
			expect(readLinkToken()).toBeNull();
		}
	});

	it('is told again when a second QR opens in the same tab', () => {
		const seen: string[] = [];
		const stop = onNewLinkToken((token) => seen.push(token));
		open('#' + B);
		open('#bolum');
		open('');
		expect(seen).toEqual([B]);
		stop();
		open('#' + A);
		expect(seen).toEqual([B]);
	});
});
