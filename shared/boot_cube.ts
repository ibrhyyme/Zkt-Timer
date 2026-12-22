// The turning ZKT cube of the loading screen: a 3.6 s loop that starts and ends on the still logo.
// It only replaces the spinning logo next to it once it is loaded and decoded, so wherever it
// cannot show (old browser, slow network) that logo stays.
//
// The bundle blocks the page's thread during a boot, and an iPhone holds an animated picture (and a
// CSS steps() animation) for as long as that lasts. So a worker draws the cube on its own canvas.
// It takes the frames from one file of still pictures and keeps only the frame it draws next: all
// 108 open would be 100 MB. It ends when the cube leaves the page. A browser that cannot do this
// gets the animated picture.
//
// Runs in three places, two of them as inline text: the page HTML (server/html_template.ts), the
// native shell (build-native-bundle.js) and LoadingCover. So: no imports, no outer references and
// no syntax that Babel would turn into a helper.
//
// onSettled runs once the cube's first frame is painted, or at once when it cannot show.
export function startBootCube(box: HTMLElement | null, onSettled?: () => void): void {
	if (!box || box.hasAttribute('data-started')) return;
	box.setAttribute('data-started', '');
	const logo = box.nextElementSibling as HTMLElement;
	const light = document.documentElement.classList.contains('theme-light');
	const file = '/public/images/boot-cube-' + (light ? 'light' : 'dark');
	let cube: HTMLElement;
	let onShow: (() => void) | undefined;

	const show = function () {
		// The loop starts only now: the cube must not turn unseen.
		box.appendChild(cube);
		box.classList.add('is-on');
		if (onShow) onShow();
		if (onSettled) {
			requestAnimationFrame(function () {
				setTimeout(onSettled, 0);
			});
		}
	};
	const ready = function () {
		// The native shell holds the cube until the splash is gone (see build-native-bundle.js).
		if (box.hasAttribute('data-hold')) {
			box.addEventListener('release', ready, { once: true });
			return;
		}
		const turn = logo.getAnimations ? logo.getAnimations()[0] : undefined;
		if (!turn || Number(turn.currentTime) <= Number(turn.effect.getTiming().delay)) {
			// Still standing: the loop opens on the same logo and moves off slowly, so it can start
			// while the native splash fades. Its still part is at the end: a fast phone shows the
			// cube for under a second, and an opening pause took most of that.
			show();
			return;
		}
		// Already turning: finish the turn quickly and take over when it is upright again.
		logo.addEventListener('animationiteration', show, { once: true });
		turn.updatePlaybackRate(4);
	};

	const usePicture = function () {
		const picture = new Image();
		picture.alt = '';
		cube = picture;
		// Straight from its URL: starting it fresh from a blob made an iPhone miss the boot.
		picture.src = file + '.avif?v=2';
		picture.decode().then(ready, function () {
			if (onSettled) onSettled();
		});
	};

	// The worker's whole code. File: frame count, the byte length of each frame, the frames. A frame
	// is the colour with its transparency as a grey picture below it, because an iPhone's ImageDecoder
	// drops transparency. createImageBitmap(blob) would keep it, but reads the blob on the page's thread.
	const draw = function () {
		const FRAME_MS = 100 / 3;
		const page = self as any;
		page.onmessage = function (start: MessageEvent) {
			const size = start.data.canvas.width;
			const pen = start.data.canvas.getContext('2d');
			const both = new OffscreenCanvas(size, 2 * size).getContext('2d', { willReadFrequently: true });
			const fail = function () {
				page.postMessage('fail');
			};
			// The picture's own priority: the page's files go first.
			fetch(start.data.url, { priority: 'low' })
				.then(function (answer) {
					if (!answer.ok) throw new Error('no frames');
					return answer.arrayBuffer();
				})
				.then(function (data) {
					const sizes = new DataView(data);
					const count = sizes.getUint32(0, true);
					const starts = [4 + 4 * count];
					for (let i = 0; i < count; i++) starts.push(starts[i] + sizes.getUint32(4 + 4 * i, true));
					const open = function (i: number) {
						const decoder = new page.ImageDecoder({
							data: new Uint8Array(data, starts[i], starts[i + 1] - starts[i]),
							type: 'image/avif',
						});
						return decoder.decode().then(function (result: any) {
							both.drawImage(result.image, 0, 0);
							result.image.close();
							decoder.close();
							const frame = both.getImageData(0, 0, size, size);
							const alpha = both.getImageData(0, size, size, size).data;
							for (let k = 3; k < alpha.length; k += 4) frame.data[k] = alpha[k - 1];
							return frame;
						});
					};
					const paint = function (frame: ImageData) {
						pen.putImageData(frame, 0, 0);
					};
					return open(0).then(function (first: ImageData) {
						paint(first);
						page.onmessage = function () {
							const began = performance.now();
							let shown = 0;
							const step = function () {
								// The next frame, or the one the clock is at when decoding fell behind.
								const next = Math.max(shown + 1, Math.ceil((performance.now() - began) / FRAME_MS));
								open(next % count).then(function (frame: ImageData) {
									setTimeout(function () {
										paint(frame);
										shown = next;
										step();
									}, Math.max(0, began + next * FRAME_MS - performance.now()));
								}, fail);
							};
							step();
						};
						page.postMessage('ready');
					});
				})
				.catch(fail);
		};
	};

	const canvas = document.createElement('canvas');
	if (!window.Worker || !('ImageDecoder' in window) || !canvas.transferControlToOffscreen) {
		usePicture();
		return;
	}
	let worker: Worker;
	try {
		canvas.width = canvas.height = 480;
		const code = URL.createObjectURL(new Blob(['(' + draw.toString() + ')()'], { type: 'text/javascript' }));
		worker = new Worker(code);
		const offscreen = canvas.transferControlToOffscreen();
		worker.postMessage({ canvas: offscreen, url: location.origin + file + '.bin?v=1' }, [offscreen]);
	} catch (e) {
		usePicture();
		return;
	}
	cube = canvas;
	onShow = function () {
		worker.postMessage('go');
	};
	// The cover is removed from several places; whichever it was, the worker ends with it.
	const watch = setInterval(function () {
		if (box.isConnected) return;
		clearInterval(watch);
		worker.terminate();
	}, 250);
	let answered = false;
	worker.onmessage = function (message) {
		if (answered) return;
		answered = true;
		if (message.data === 'ready') {
			ready();
			return;
		}
		worker.terminate();
		onShow = undefined;
		usePicture();
	};
	worker.onerror = function () {
		worker.onmessage({ data: 'fail' } as MessageEvent);
	};
}
