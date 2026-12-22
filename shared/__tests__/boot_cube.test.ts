import { startBootCube } from '../boot_cube';

// The page HTML and the native shell carry this function as text, so it may lean on nothing
// outside itself: an import, a constant above it or a Babel helper would throw in the page.
describe('startBootCube', () => {
	const calls: string[] = [];
	const element = () => {
		const attrs: Record<string, string> = {};
		return {
			attrs,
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
	const inPage = (image: object) =>
		new Function('document', 'Image', 'requestAnimationFrame', 'return ' + startBootCube.toString())(
			{ documentElement: element() },
			image,
			(cb: () => void) => cb()
		) as typeof startBootCube;
	const settle = () => new Promise((done) => setTimeout(done, 0));
	const file = '/public/images/boot-cube-dark.avif?v=2';
	const inlined = inPage(FakeImage);

	beforeEach(() => (calls.length = 0));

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
});
