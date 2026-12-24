import { UserAccount } from '../../server/schemas/UserAccount.schema';

// The Kamera Timer (timer_type 'camera') is open to admins only while it is tested. The single
// switch point, read wherever the feature is consumed: the pickers (useTimerChoices),
// useCameraTimerOwnsInput (KeyWatcher, TimeDisplay), the brain probe and the help page.
// The server checks the same rule before it hands out the brain (server/api/camera_timer.ts)
// and before it pairs a phone camera (server/camera_link/events.ts), so opening it to more
// people means changing all three.
export function canUseCameraTimer(me?: UserAccount | null): boolean {
	return !!me?.admin;
}
