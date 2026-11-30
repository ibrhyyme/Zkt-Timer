import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isWatchTimerPlatform, peekWatchTimerProbe, probeWatchTimer, setWatchContext } from './plugin';
import { useWatchTimerStatus } from './status_store';
import { useSettings } from '../hooks/useSettings';
import { watchLanguage, watchReadyHold } from './decision';
import type { WatchLinkStatus } from './types';

/**
 * undefined while the probe runs, null on web, Android and every binary without the plugin
 * (only the private release build ships it), otherwise the live link status. While it is
 * known, the watch is kept told whether this account may use it, in which language to speak and
 * how long a resting hand waits for ready: the watch refuses to start without Pro.
 */
export function useWatchTimerAvailability(shouldProbe: boolean, allowed: boolean): WatchLinkStatus | null | undefined {
	const { i18n } = useTranslation();
	const live = useWatchTimerStatus().link;
	const [probed, setProbed] = useState<WatchLinkStatus | null | undefined>(() => {
		if (!shouldProbe || !isWatchTimerPlatform()) return null;
		return peekWatchTimerProbe();
	});

	useEffect(() => {
		if (!shouldProbe || !isWatchTimerPlatform()) {
			setProbed(null);
			return;
		}
		let alive = true;
		probeWatchTimer().then((result) => {
			if (alive) setProbed(result);
		});
		return () => {
			alive = false;
		};
	}, [shouldProbe]);

	const link = probed ? live ?? probed : probed;
	const lang = watchLanguage(i18n?.language);
	const activated = !!link?.paired;
	const readyHold = watchReadyHold(useSettings('watch_ready_hold'));

	useEffect(() => {
		if (activated) setWatchContext(allowed, lang, readyHold);
	}, [activated, allowed, lang, readyHold]);

	return link;
}
