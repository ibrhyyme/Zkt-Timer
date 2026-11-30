import { useEffect, useState } from 'react';
import type { WatchDetectorState, WatchLinkStatus } from './types';
import { watchLinkLive } from './decision';

/**
 * What the watch last said, for the rest of the timer page. Like the magnet's and the camera's,
 * the green state lives here, not in canStart: KeyWatcher relies on canStart never being true
 * without a live Space or touch hold.
 */
export interface WatchTimerStatus {
	/** null: no plugin (every binary but the private release build) or not probed yet. */
	link: WatchLinkStatus | null;
	sessionOn: boolean;
	sessionBy: 'phone' | 'watch' | null;
	detector: WatchDetectorState;
}

const INITIAL: WatchTimerStatus = { link: null, sessionOn: false, sessionBy: null, detector: 'waitingScramble' };

let status: WatchTimerStatus = INITIAL;
const listeners = new Set<() => void>();

export function getWatchTimerStatus(): WatchTimerStatus {
	return status;
}

export function setWatchTimerStatus(partial: Partial<WatchTimerStatus>): void {
	const next = { ...status, ...partial };
	if (
		next.link === status.link &&
		next.sessionOn === status.sessionOn &&
		next.sessionBy === status.sessionBy &&
		next.detector === status.detector
	) {
		return;
	}
	status = next;
	listeners.forEach((listener) => listener());
}

export function useWatchTimerStatus(): WatchTimerStatus {
	const [value, setValue] = useState(getWatchTimerStatus);
	useEffect(() => {
		const update = () => setValue(getWatchTimerStatus());
		listeners.add(update);
		update();
		return () => {
			listeners.delete(update);
		};
	}, []);
	return value;
}

/** Digits green: the watch is ready, lifting the hand starts. */
export function watchGreen(s: WatchTimerStatus): boolean {
	return s.sessionOn && watchLinkLive(s.link) && s.detector === 'ready';
}

/** Digits orange: scramble done, the hand is settling. */
export function watchOrange(s: WatchTimerStatus): boolean {
	return s.sessionOn && watchLinkLive(s.link) && s.detector === 'armed';
}
