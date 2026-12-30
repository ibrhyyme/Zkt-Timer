/**
 * When the announcement window may take the screen. An open window owns Space, so one that came
 * up during a solve left the key that stops the timer dead. And it never goes over another
 * window: the Bluetooth search closes the newest one when it is done, which was then this one.
 */

/** Rooms, battles and the trainer's practices keep their clock outside the store. */
const OWN_CLOCK = /^\/(rooms\/.|battle|duel\/|trainer\/.)/;

/** Quiet time first: a press, the inspection and the solve follow each other with short gaps. */
export const IDLE_BEFORE_OPEN_MS = 1000;

export function mayOpenAnnouncement({general, timer}: any, pathname: string): boolean {
	if (general.modals.length > 0 || OWN_CLOCK.test(pathname)) return false;
	return !(
		timer.timeStartedAt ||
		timer.inInspection ||
		// Held Space or finger, hands on a wired or Bluetooth timer
		timer.spaceTimerStarted ||
		timer.canStart ||
		// Scrambled smart or virtual cube: the next turn starts the solve
		timer.smartCanStart ||
		timer.virtualArmed
	);
}
