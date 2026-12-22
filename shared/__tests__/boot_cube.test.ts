import { startBootCube } from '../boot_cube';

// The page HTML and the native shell carry this function as text, so it may lean on nothing
// outside itself: an import, a constant above it or a Babel helper would throw in the page.
describe('startBootCube', () => {
	const calls: string[] = [];
	const element = () => {
		const attrs: Record<string, string> = {};
		return {
			attrs,
			isConnected: true,
			classList: { add: (c: string) => calls.push('class ' + c), contains: () => false },
			hasAttribute: (n: string) => n in attrs,
			setAttribute: (n: string, v: string) => (attrs[n] = v),
			appendChild: () => calls.push('cube in'),
			addEventListener: (n: string) => calls.push('waits for ' + n),
			nextElementSibling: { getAnimations: () => [] as unknown[] },
		};
	};
	class FakeImage {
		src = '';
		decode() {
			calls.push(this.src);
			return Promise.resolve();
		}
	}
	// A page with a canvas that a worker can draw on, or one that only knows pictures.
	const workers: FakeWorker[] = [];
	class FakeWorker {
		onmessage: (m: { data: string }) => void;
		constructor() {
			workers.push(this);
		}
		postMessage(m: { url?: string }) {
			calls.push(m.url ? 'worker ' + m.url : 'worker ' + m);
		}
		terminate() {
			calls.push('worker ends');
		}
	}
	const inPage = (image: object, canDraw = false) =>
		new Function(
			...['document', 'Image', 'requestAnimationFrame', 'window', 'Worker', 'URL', 'location'],
			'return ' + startBootCube.toString()
		)(
			{
				documentElement: element(),
				createElement: () => (canDraw ? { transferControlToOffscreen: () => ({}) } : {}),
			},
			image,
			(cb: () => void) => cb(),
			{ Worker: FakeWorker, ImageDecoder: {} },
			FakeWorker,
			{ createObjectURL: () => 'blob:code' },
			{ origin: 'https://zktimer.app' }
		) as typeof startBootCube;
	const settle = () => new Promise((done) => setTimeout(done, 0));
	const file = '/public/images/boot-cube-dark.avif?v=2';
	const inlined = inPage(FakeImage);

	beforeEach(() => {
		calls.length = 0;
		workers.length = 0;
	});

	it('runs from its own text and shows the cube once', async () => {
		const box = element() as any;
		inlined(box);
		inlined(box);
		await settle();
		expect(calls).toEqual([file, 'cube in', 'class is-on']);
	});

	it('waits for the native splash while held', async () => {
		const box = element() as any;
		box.setAttribute('data-hold', '');
		inlined(box);
		await settle();
		expect(calls).toEqual([file, 'waits for release']);
	});

	it('keeps the logo and lets the boot go on when the picture cannot be read', async () => {
		class Unreadable extends FakeImage {
			decode() {
				return Promise.reject(new Error('no avif'));
			}
		}
		const onSettled = jest.fn();
		inPage(Unreadable)(element() as any, onSettled);
		await settle();
		expect(calls).toEqual([]);
		expect(onSettled).toHaveBeenCalledTimes(1);
	});

	describe('drawn by a worker', () => {
		beforeEach(() => jest.useFakeTimers({ doNotFake: ['performance'] } as any));
		afterEach(() => jest.useRealTimers());
		const frames = 'worker https://zktimer.app/public/images/boot-cube-dark.bin?v=1';

		it('starts turning when it is shown and ends when the cover is gone', () => {
			const box = element() as any;
			inPage(FakeImage, true)(box);
			expect(calls).toEqual([frames]);
			workers[0].onmessage({ data: 'ready' });
			expect(calls).toEqual([frames, 'cube in', 'class is-on', 'worker go']);
			jest.advanceTimersByTime(1000);
			expect(calls).not.toContain('worker ends');
			box.isConnected = false;
			jest.advanceTimersByTime(1000);
			expect(calls.filter((c) => c === 'worker ends')).toHaveLength(1);
			expect(jest.getTimerCount()).toBe(0);
		});

		it('falls back to the picture when the worker cannot draw', async () => {
			inPage(FakeImage, true)(element() as any);
			workers[0].onmessage({ data: 'fail' });
			await Promise.resolve();
			expect(calls).toEqual([frames, 'worker ends', file, 'cube in', 'class is-on']);
		});
	});
});
