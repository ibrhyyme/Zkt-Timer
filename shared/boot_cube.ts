// The ZKT logo of the loading screen: the cube turns, and two pen tips draw the hexagon around it from
// the top corner down both sides. A 3.6 s loop that starts and ends on the still logo.
// It only replaces the spinning logo next to it once it is loaded and decoded, so wherever it
// cannot show (old browser, slow network) that logo stays.
//
// The bundle blocks the page's thread during a boot, and an iPhone holds an animated picture (and a
// CSS steps() animation) for as long as that lasts. So a worker draws the cube on its own canvas.
// It takes the frames from one file of still pictures and keeps only the frame it draws next: all
// 108 open would be 56 MB. It ends when the cube leaves the page. A browser that cannot do this
// gets the animated picture. The hexagon is SVG moved by transform and opacity alone, which the
// browser's compositor runs without the page's thread.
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
	const file = '/public/images/launch-cube-' + (light ? 'light' : 'dark');
	let cube: HTMLElement;
	let onShow: (() => void) | undefined;
	// How long the native splash still fades over the cube (see build-native-bundle.js). The first
	// frame stands for that long: a logo moving under the fading one shows twice.
	const still = Number(box.getAttribute('data-still'));

	// The hexagon, in the render's units: 5 across, centre 0, the cube's edge is 2.
	const drawHexagon = function () {
		const LOOP_MS = 3600;
		const colors = light ? ['#1c736a', '#4e624a', '#8f4a20'] : ['#31c0b0', '#83a47b', '#ee7b39'];
		const line =
			'<svg viewBox="-2.5 -2.5 5 5"><defs><linearGradient id="zt-boot-line" gradientUnits="userSpaceOnUse" x1="-.85" x2=".85" y1="0" y2="0">' +
			'<stop stop-color="' + colors[0] + '"/><stop offset=".5" stop-color="' + colors[1] + '"/><stop offset="1" stop-color="' + colors[2] + '"/>' +
			'</linearGradient></defs><path fill="none" stroke="url(#zt-boot-line)" stroke-width=".25" d="M0-2.028L1.734-1.01V1.01L0 2.028L-1.734 1.01V-1.01Z"/></svg>';
		const ring = document.createElement('span');
		ring.className = 'zt-boot-cube__ring';
		// The faint trace, the window the drawn line shows through, and the two pen tips.
		ring.innerHTML =
			'<span>' + line + '</span><span><span>' + line + '</span></span>' +
			'<i style="color:' + colors[0] + '"></i><i style="color:' + colors[2] + '"></i>';
		box.appendChild(ring);
		const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (!ring.animate || calm) return;

		// Both sides go down together, so one window sliding down draws both. Its content slides the
		// other way and stays in place. Seconds: the trace appears, a line is drawn, it fades, and
		// the second one is complete as the cube lands.
		const draws = [[0.07, 0.49], [2.1, 2.9]];
		const slide: [number, number][] = [[0, 0]];
		const ink: [number, number][] = [[0, 1], [0.0699, 0], [0.07, 1], [1.7, 1], [2, 0], [2.0999, 0], [2.1, 1], [3.6, 1]];
		const path: [number, number, number][] = [[0, 0, -2.028]];
		const glow: [number, number][] = [[0, 0]];
		draws.forEach(function (draw) {
			const from = draw[0];
			const length = draw[1] - from;
			slide.push([from - 0.0001, slide[slide.length - 1][1]]);
			for (let i = 0; i <= 30; i++) {
				const t = i / 30;
				const along = 3 * (0.55 * t + 0.45 * t * t * (3 - 2 * t));
				const x = 1.734 * Math.min(along, 1, 3 - along);
				const y = along < 1 ? 1.018 * along - 2.028 : along < 2 ? 2.02 * along - 3.03 : 1.018 * along - 1.026;
				// The line is wider than a point: the window's edge starts above it and ends below it.
				const edge = y - 0.3 * Math.max(0, 1 - along / 0.24) + 0.3 * Math.max(0, (along - 2.76) / 0.24);
				slide.push([from + length * t, edge - 2.5]);
				path.push([from + length * t, x, y]);
			}
			glow.push([from, 0], [from + 0.05, 1], [draw[1], 1], [draw[1] + 0.15, 0]);
		});
		slide.push([3.6, slide[slide.length - 1][1]]);
		path.push([3.6, 0, 2.028]);
		glow.push([3.6, 0]);

		const play = function (element: Element, frames: Keyframe[]) {
			element.animate(frames, { duration: LOOP_MS, iterations: Infinity, delay: still });
		};
		const fade = function (at: [number, number]) {
			return { offset: at[0] / 3.6, opacity: at[1] };
		};
		const move = function (side: number) {
			return function (at: [number, number]) {
				return { offset: at[0] / 3.6, transform: 'translateY(' + side * at[1] * 20 + '%)' };
			};
		};
		const pen = ring.children[1];
		play(pen, ink.map(fade));
		play(pen, slide.map(move(1)));
		play(pen.children[0], slide.map(move(-1)));
		[-1, 1].forEach(function (side, i) {
			const tip = ring.children[2 + i];
			play(tip, glow.map(fade));
			play(
				tip,
				path.map(function (at) {
					return { offset: at[0] / 3.6, transform: 'translate(' + side * at[1] * 80 + '%,' + at[2] * 80 + '%)' };
				})
			);
		});
	};

	const show = function () {
		// The loop starts only now: the cube must not turn unseen.
		drawHexagon();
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
			// Still standing: the loop opens on the same logo, so it can take over at once. Its still
			// part is at the end: a fast phone shows the cube for under a second, and an opening
			// pause took most of that.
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
		picture.src = file + '.avif?v=1';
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
						page.onmessage = function (go: MessageEvent) {
							const began = performance.now() + go.data;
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
		canvas.width = canvas.height = 360;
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
		worker.postMessage(still);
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
