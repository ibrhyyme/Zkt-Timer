import { useEffect, useRef } from 'react';

/**
 * Writes layout viewport height to --stable-vh CSS variable.
 * Since Capacitor KeyboardResize.None + window.innerHeight are used,
 * value doesn't change even if keyboard opens; only orientation/real resize triggers.
 */
export function useStableViewportHeight() {
	const stableHeight = useRef<number>(0);
	const stableWidth = useRef<number>(0);

	useEffect(() => {
		function getViewportHeight(): number {
			return window.innerHeight;
		}

		function setStableHeight(h: number) {
			stableHeight.current = h;
			stableWidth.current = window.innerWidth;
			document.documentElement.style.setProperty('--stable-vh', `${h}px`);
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
