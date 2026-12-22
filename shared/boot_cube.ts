// The turning ZKT cube of the loading screen: a 3.6 s loop that starts and ends on the still logo.
// It only replaces the spinning logo next to it once it is loaded and decoded, so wherever it
// cannot show (old browser, slow network) that logo stays.
//
// An animated picture and not a video. The bundle blocks the page's thread during a boot: Chrome
// and Android keep the picture turning through that, an iPhone holds its frame. That block is
// 0.15-0.27 s on an iPhone 15 Pro, right after the loop's slow first frames. A video needs
// 0.8-1.2 s to start there, by which time the app is open.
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
	const cube = new Image();
	cube.alt = '';

	const show = function () {
		// A picture starts its loop when it is first painted, so it goes in only now.
		box.appendChild(cube);
		box.classList.add('is-on');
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

	// Straight from its URL. Safari then picks the loop up where the last page load left it, but
	// starting it fresh from a blob made an iPhone miss the boot.
	cube.src = '/public/images/boot-cube-' + (light ? 'light' : 'dark') + '.avif?v=2';
	cube.decode().then(ready, function () {
		if (onSettled) onSettled();
	});
}
