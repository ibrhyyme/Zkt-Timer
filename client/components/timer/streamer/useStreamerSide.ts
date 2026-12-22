import { useSyncExternalStore } from 'react';

// A phone by its short side, the same 600 the native shells use to lock phones upright.
const UPRIGHT_PHONE = '(orientation: portrait) and (max-width: 599.98px)';
const SIDEWAYS_PHONE = '(orientation: landscape) and (max-height: 599.98px)';

function subscribe(onChange: () => void) {
	const queries = [UPRIGHT_PHONE, SIDEWAYS_PHONE].map((query) => window.matchMedia(query));
	queries.forEach((query) => query.addEventListener('change', onChange));
	return () => queries.forEach((query) => query.removeEventListener('change', onChange));
}

function read(): 'upright' | 'sideways' | null {
	if (window.matchMedia(UPRIGHT_PHONE).matches) return 'upright';
	return window.matchMedia(SIDEWAYS_PHONE).matches ? 'sideways' : null;
}

/**
 * Streamer Mode on a phone is a wide screen with one scramble line over giant digits
 * (_TimerStreamerSide.scss). The app keeps phones upright, so there the page itself is drawn
 * turned; a phone browser that already rotated needs only the layout.
 */
export function useStreamerSide(enabled: boolean): { side: boolean; turned: boolean } {
	const phone = useSyncExternalStore(subscribe, read, () => null);
	return { side: enabled && !!phone, turned: enabled && phone === 'upright' };
}
