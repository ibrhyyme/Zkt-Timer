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
			getAttribute: (n: string) => attrs[n] ?? null,
			setAttribute: (n: string, v: string) => (attrs[n] = v),
			appendChild: (n: { className?: string }) => calls.push(n.className ? 'hexagon in' : 'cube in'),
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
	// Every part of the hexagon that moves, with its frames.
	type Move = { part: string; frames: Keyframe[]; options: KeyframeAnimationOptions };
	const moves: Move[] = [];
	const part = (name: string, children: unknown[] = []) => ({
		children,
		animate: (frames: Keyframe[], options: KeyframeAnimationOptions) => moves.push({ part: name, frames, options }),
	});
	const hexagon = () => part('ring', [part('trace'), part('window', [part('line')]), part('left tip'), part('right tip')]);
	const inPage = (image: object, canDraw = false, reducedMotion = false) =>
		new Function(
			...['document', 'Image', 'requestAnimationFrame', 'window', 'Worker', 'URL', 'location'],
			'return ' + startBootCube.toString()
		)(
			{
				documentElement: element(),
				createElement: (tag: string) =>
					tag === 'span' ? hexagon() : canDraw ? { transferControlToOffscreen: () => ({}) } : {},
			},
			image,
			(cb: () => void) => cb(),
			{ Worker: FakeWorker, ImageDecoder: {}, matchMedia: () => ({ matches: reducedMotion }) },
			FakeWorker,
			{ createObjectURL: () => 'blob:code' },
			{ origin: 'https://zktimer.app' }
		) as typeof startBootCube;
	const settle = () => new Promise((done) => setTimeout(done, 0));
	const file = '/public/images/launch-cube-dark.avif?v=1';
	const inlined = inPage(FakeImage);

	beforeEach(() => {
		calls.length = 0;
		workers.length = 0;
		moves.length = 0;
	});

	it('runs from its own text and shows the cube once', async () => {
		const box = element() as any;
		inlined(box);
		inlined(box);
		await settle();
		expect(calls).toEqual([file, 'hexagon in', 'cube in', 'class is-on']);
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

	describe('the hexagon', () => {
		const run = async (reducedMotion = false) => {
			inPage(FakeImage, false, reducedMotion)(element() as any);
			await settle();
		};
		const slides = (name: string) =>
			moves
				.filter((m) => m.part === name && 'transform' in m.frames[0])[0]
				.frames.map((f) => ({ at: f.offset as number, by: (f.transform as string).match(/-?[\d.]+(e-?\d+)?/g).map(Number) }));

		it('gives the browser frames it accepts', async () => {
			await run();
			expect(moves).toHaveLength(7);
			for (const { frames } of moves) {
				const at = frames.map((f) => f.offset as number);
				expect([at[0], at[at.length - 1]]).toEqual([0, 1]);
				expect(at).toEqual([...at].sort((a, b) => a - b));
			}
		});

		it('keeps the line in place while the window slides over it', async () => {
			await run();
			const line = slides('line');
			slides('window').forEach((w, i) => expect(w.by[0] + line[i].by[0]).toBeCloseTo(0));
		});

		it('draws both sides at once, from the top corner to the bottom one, before the app opens', async () => {
			await run();
			const left = slides('left tip');
			const right = slides('right tip');
			left.forEach((l, i) => {
				expect(l.by[0]).toBeCloseTo(-right[i].by[0]);
				expect(l.by[1]).toBeCloseTo(right[i].by[1]);
			});
			const first = right.filter((r) => r.at >= 0.07 / 3.6 && r.at <= 0.5 / 3.6);
			expect(first[0].by[0]).toBeCloseTo(0);
			expect(first[0].by[1]).toBeCloseTo(-2.028 * 80);
			expect(first[30].by[0]).toBeCloseTo(0);
			expect(first[30].by[1]).toBeCloseTo(2.028 * 80);
			expect(first[30].at * 3.6).toBeCloseTo(0.49);
			first.slice(1).forEach((r, i) => expect(r.by[1]).toBeGreaterThan(first[i].by[1]));
		});

		it('stands still, complete, with reduced motion', async () => {
			await run(true);
			expect(calls).toEqual([file, 'hexagon in', 'cube in', 'class is-on']);
			expect(moves).toEqual([]);
		});
	});

	describe('drawn by a worker', () => {
		beforeEach(() => jest.useFakeTimers({ doNotFake: ['performance'] } as any));
		afterEach(() => jest.useRealTimers());
		const frames = 'worker https://zktimer.app/public/images/launch-cube-dark.bin?v=1';

		it('starts turning when it is shown and ends when the cover is gone', () => {
			const box = element() as any;
			inPage(FakeImage, true)(box);
			expect(calls).toEqual([frames]);
			workers[0].onmessage({ data: 'ready' });
			expect(calls).toEqual([frames, 'hexagon in', 'cube in', 'class is-on', 'worker 0']);
			jest.advanceTimersByTime(1000);
			expect(calls).not.toContain('worker ends');
			box.isConnected = false;
			jest.advanceTimersByTime(1000);
			expect(calls.filter((c) => c === 'worker ends')).toHaveLength(1);
			expect(jest.getTimerCount()).toBe(0);
		});

		it('stands still for as long as the native splash fades over it', () => {
			const box = element() as any;
			box.setAttribute('data-hold', '');
			box.setAttribute('data-still', '150');
			let release: () => void;
			box.addEventListener = (_: string, cb: () => void) => (release = cb);
			inPage(FakeImage, true)(box);
			workers[0].onmessage({ data: 'ready' });
			expect(calls).toEqual([frames]);
			delete box.attrs['data-hold'];
			release();
			expect(calls).toEqual([frames, 'hexagon in', 'cube in', 'class is-on', 'worker 150']);
			expect(moves.map((m) => m.options.delay)).toEqual(moves.map(() => 150));
		});

		it('falls back to the picture when the worker cannot draw', async () => {
			inPage(FakeImage, true)(element() as any);
			workers[0].onmessage({ data: 'fail' });
			await Promise.resolve();
			expect(calls).toEqual([frames, 'worker ends', file, 'hexagon in', 'cube in', 'class is-on']);
		});
	});
});
