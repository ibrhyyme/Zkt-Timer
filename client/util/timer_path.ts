import {isNative} from './platform';

/**
 * Where the timer lives. On the web it is the site root: "/" is the address Google ranks
 * for "cube timer" and friends, and moving the timer to /timer (2026-12-14) cost those
 * rankings, so /timer 301s back to "/". The native app keeps /timer, because its "/" is the
 * start screen that sends a new install to the landing (RootRedirect).
 */
export function timerPath(): string {
	return isNative() ? '/timer' : '/';
}

export function isTimerPath(pathname: string): boolean {
	return pathname === timerPath();
}
