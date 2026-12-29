import { useEffect, useSyncExternalStore } from 'react';
import { holdLandscape } from '../../../util/landscape-hold';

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
 * (_TimerStreamerSide.scss). The app lays its window on its side for it; an app from before that
 * plugin keeps the phone upright, so there the page itself is drawn turned. A window already on
 * its side, a rotated phone browser included, needs only the layout.
 */
export function useStreamerSide(enabled: boolean): { side: boolean; turned: boolean } {
	const phone = useSyncExternalStore(subscribe, read, () => null);

	// Follows the mode, not the phone's current side: the window is neither for a moment as it turns.
	useEffect(() => {
		if (!enabled) return undefined;
		holdLandscape(true);
		return () => holdLandscape(false);
	}, [enabled]);

	return { side: enabled && !!phone, turned: enabled && phone === 'upright' };
}
