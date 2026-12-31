import { useEffect, useRef } from 'react';

/** `100svh` in pixels. Every browser that gets the scrolling page has the unit (DefaultTimer). */
function viewportHeightWithBars(): number {
	const probe = document.createElement('div');
	probe.style.cssText = 'position:fixed;top:0;height:100svh;visibility:hidden';
	document.body.appendChild(probe);
	const height = probe.getBoundingClientRect().height;
	probe.remove();
	return height;
}

/**
 * Writes layout viewport height to --stable-vh CSS variable.
 * Since Capacitor KeyboardResize.None + window.innerHeight are used,
 * value doesn't change even if keyboard opens; only orientation/real resize triggers.
 *
 * `pageScrolls`: the page has text under the timer. The browser folds its bars away while that
 * is read, which grows the viewport and with it the stored height.
 */
export function useStableViewportHeight(pageScrolls: boolean) {
	const stableHeight = useRef<number>(0);
	const stableWidth = useRef<number>(0);

	function setStableHeight(h: number) {
		stableHeight.current = h;
		stableWidth.current = window.innerWidth;
		document.documentElement.style.setProperty('--stable-vh', `${h}px`);
	}

	// Once the page stops scrolling the bars are back, but maybe not yet, and the shrink they
	// cause looks like the keyboard's below. So the height with the bars showing is stored.
	useEffect(() => {
		if (!pageScrolls) return undefined;
		return () => setStableHeight(viewportHeightWithBars());
	}, [pageScrolls]);

	useEffect(() => {
		function getViewportHeight(): number {
			return window.innerHeight;
		}

		setStableHeight(getViewportHeight());

		function onResize() {
			const currentHeight = getViewportHeight();
			// A shrink at the same width is the keyboard (Android WebView shrinks for it), which
			// must not lower --stable-vh or black space is left after it closes. A width change
			// is the screen itself: a foldable opened or closed, split screen, a window resize.
			if (currentHeight > stableHeight.current || window.innerWidth !== stableWidth.current) {
				setStableHeight(currentHeight);
			}
		}

		function onOrientationChange() {
			setTimeout(() => {
				setStableHeight(getViewportHeight());
			}, 200);
		}

		window.addEventListener('resize', onResize);
		window.addEventListener('orientationchange', onOrientationChange);

		return () => {
			window.removeEventListener('resize', onResize);
			window.removeEventListener('orientationchange', onOrientationChange);
		};
	}, []);
}
