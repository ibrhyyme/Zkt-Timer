/** Google's script, faked: what the page asks for, and what happens to it when nothing comes. */

type Loader = typeof import('../ad_loader');

let tags: any[];
let observers: {callback: () => void; disconnected: boolean}[];

function fakePage(nonce: string | null) {
	tags = [];
	observers = [];
	(global as any).window = {};
	(global as any).document = {
		querySelector: () => (nonce === null ? null : {nonce}),
		createElement: () => ({}),
		head: {appendChild: (tag: any) => tags.push(tag)},
	};
	(global as any).MutationObserver = class {
		private entry: (typeof observers)[number];
		constructor(callback: () => void) {
			this.entry = {callback, disconnected: false};
			observers.push(this.entry);
		}
		observe() {}
		disconnect() {
			this.entry.disconnected = true;
		}
	};
}

function fakeSlot(isConnected = true) {
	const slot: any = {isConnected, status: null, getAttribute: () => slot.status};
	return slot;
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

let loader: Loader;
beforeEach(() => {
	fakePage('abc');
	jest.isolateModules(() => {
		loader = require('../ad_loader');
	});
});

afterEach(() => {
	for (const name of ['window', 'document', 'MutationObserver', 'fetch']) delete (global as any)[name];
});

describe('asking for an ad', () => {
	it('is never personalised, and says so before the script is there', () => {
		void loader.requestAd(fakeSlot());
		expect((global as any).window.adsbygoogle.requestNonPersonalizedAds).toBe(1);
		expect(tags).toHaveLength(1);
		expect(tags[0].nonce).toBe('abc');
		expect(tags[0].src).toContain('client=ca-pub-9450540707401620');
	});

	it('loads the script once for every place', async () => {
		const push = ((global as any).window.adsbygoogle = [] as any);
		void loader.requestAd(fakeSlot());
		void loader.requestAd(fakeSlot());
		expect(tags).toHaveLength(1);
		tags[0].onload();
		await settle();
		expect(push).toHaveLength(2);
	});

	it('is answered by the status Google writes on the slot', async () => {
		for (const [status, filled] of [
			['filled', true],
			['unfilled', false],
			['unfill-optimized', false],
		] as const) {
			const slot = fakeSlot();
			const answer = loader.requestAd(slot);
			tags[0].onload();
			await settle();
			slot.status = status;
			observers[observers.length - 1].callback();
			expect(await answer).toBe(filled);
			expect(observers[observers.length - 1].disconnected).toBe(true);
		}
	});

	it('comes to nothing when the script is blocked', async () => {
		const answer = loader.requestAd(fakeSlot());
		tags[0].onerror();
		expect(await answer).toBe(false);
	});

	it('comes to nothing when Google throws, and the page does not see the error', async () => {
		const answer = loader.requestAd(fakeSlot());
		(global as any).window.adsbygoogle = {
			push: () => {
				throw new Error('TagError');
			},
		};
		tags[0].onload();
		expect(await answer).toBe(false);
	});

	it('is dropped when the place has gone meanwhile', async () => {
		const answer = loader.requestAd(fakeSlot(false));
		tags[0].onload();
		expect(await answer).toBe(false);
		expect((global as any).window.adsbygoogle).toHaveLength(0);
	});
});

it('a page has Google\'s script from the first ad asked for, unless it was blocked', () => {
	expect(loader.hasAdScript()).toBe(false);
	void loader.requestAd(fakeSlot());
	expect(loader.hasAdScript()).toBe(true);
	tags[0].onerror();
	expect(loader.hasAdScript()).toBe(false);
});

describe('the server\'s say', () => {
	it('is asked for once and never kept by the browser', async () => {
		const ask = ((global as any).fetch = jest.fn(async () => ({json: async () => ({allowed: true})})));
		expect(await loader.askGuestAds()).toBe(true);
		expect(await loader.askGuestAds()).toBe(true);
		expect(ask).toHaveBeenCalledTimes(1);
		expect(ask).toHaveBeenCalledWith('/api/guest-ads', {cache: 'no-store'});
	});

	it('is a no when it cannot be reached, and is asked for again', async () => {
		(global as any).fetch = jest.fn(async () => {
			throw new Error('offline');
		});
		expect(await loader.askGuestAds()).toBe(false);
		(global as any).fetch = jest.fn(async () => ({json: async () => ({allowed: true})}));
		expect(await loader.askGuestAds()).toBe(true);
	});

	it('is a no for anything but true', async () => {
		(global as any).fetch = jest.fn(async () => ({json: async () => ({allowed: 'yes'})}));
		expect(await loader.askGuestAds()).toBe(false);
	});
});

it('a page without the ad\'s policy has no key', () => {
	fakePage(null);
	expect(loader.pageNonce()).toBeNull();
});
