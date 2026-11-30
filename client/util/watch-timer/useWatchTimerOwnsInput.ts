import { useMe } from '../hooks/useMe';
import { useSettings } from '../hooks/useSettings';
import { canUseWatchTimer } from '../../lib/watch-timer-access';
import { watchTimerOwnsInput } from '../../components/timer/helpers/timer_type_catalog';
import { useWatchTimerAvailability } from './availability';

/**
 * Whether the Watch Timer drives the timer right now. False for every other input, and for a
 * Watch selection that may not run (no Pro, or a binary without the plugin): those fall back
 * to the touch timer instead of a timer nothing can start. The stored selection is a synced
 * setting, so the access rule is checked here, at the point of consumption.
 */
export function useWatchTimerOwnsInput(): boolean {
	const me = useMe();
	const timerType = useSettings('timer_type');
	const manualEntry = useSettings('manual_entry');
	const allowed = canUseWatchTimer(me);
	const link = useWatchTimerAvailability(timerType === 'watch', allowed);
	return watchTimerOwnsInput({ timerType, manualEntry: !!manualEntry, allowed, link });
}
