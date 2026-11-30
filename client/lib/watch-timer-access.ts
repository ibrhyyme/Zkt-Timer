import { UserAccount } from '../../server/schemas/UserAccount.schema';
import { isPro, isProEnabled } from './pro';

// The Watch Timer (timer_type 'watch': an Apple Watch starts and stops the solve) is a Pro
// feature, the same rule as the Magnet Timer. The single switch point, read wherever the
// feature is consumed: useWatchTimerOwnsInput (KeyWatcher, TimeDisplay), the pickers
// (useTimerChoices, Pro badge) and the context sent to the watch, which refuses to start
// without it, so an expired subscription stops the watch too.
export function canUseWatchTimer(me?: UserAccount | null): boolean {
	return !isProEnabled() || isPro(me ?? undefined) || !!me?.admin;
}
