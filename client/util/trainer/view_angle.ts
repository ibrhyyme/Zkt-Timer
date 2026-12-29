/**
 * The angle the trainer's smart cube is seen from, in degrees: from above, and with how much of its right
 * side in view. One for study, sets, the endless practices and Attack. The timer, the replay and the case
 * pictures have their own (cube_view/view_defaults.ts).
 */
export interface ViewAngle {
	tilt: number;
	turn: number;
}

export const TRAINER_VIEW: ViewAngle = {tilt: 34, turn: 27};

const KEY = 'trainer_view_angle';

/** As the camera pad left it on this device, or the trainer's own. */
export function readViewAngle(): ViewAngle {
	try {
		const {tilt, turn} = JSON.parse(localStorage.getItem(KEY) || '{}') ?? {};
		if (Number.isFinite(tilt) && Number.isFinite(turn)) return {tilt, turn};
	} catch {
		// Unreadable or no storage: the trainer's own.
	}
	return TRAINER_VIEW;
}

/** Null goes back to the trainer's own. */
export function keepViewAngle(angle: ViewAngle | null) {
	try {
		if (angle) localStorage.setItem(KEY, JSON.stringify(angle));
		else localStorage.removeItem(KEY);
	} catch {
		// Full or blocked storage: it lasts for the visit.
	}
}
