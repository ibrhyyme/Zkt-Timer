import { getActiveSessionId } from '../../../db/sessions/active';
import { getSetting } from '../../../db/settings/query';
import { setSettings } from '../../../db/settings/update';
import { setTimerParam } from './params';
import { commitScramble } from './scramble';
import { lockedScrambleFor, scrambleBucketKey } from './scramble_lock';
import { markBucketSession } from './session_bucket';

interface CarriedScramble {
	cubeType: string;
	subset: string;
	scramble: string;
}

/** A scramble another page hands to the timer that is about to open. Used once. */
let carried: CarriedScramble | null = null;

/**
 * Selects the bucket in the timer, as its own cube picker would, and keeps the scramble for
 * the timer's next mount. The caller then navigates to the timer.
 */
export function carryScrambleToTimer(cubeType: string, subset: string, scramble: string): void {
	carried = { cubeType, subset, scramble };
	void setSettings({ cube_type: cubeType, scramble_subset: subset });
	// Picked for the session the timer opens on: without this the first mount after a launch
	// would move the bucket back to the one that session last solved.
	markBucketSession(getActiveSessionId());
}

/**
 * Puts the carried scramble on the opening timer. The bucket is marked as served with it: the
 * layout that mounts next asks for a scramble of any bucket that is not (useScrambleForBucket),
 * and that one would replace it. A scramble locked in this bucket wins, and
 * a scramble the timer did not open on the bucket of is dropped.
 */
export function serveCarriedScramble(): boolean {
	const served = carried;
	carried = null;
	if (
		!served ||
		getSetting('cube_type') !== served.cubeType ||
		getSetting('scramble_subset') !== served.subset ||
		lockedScrambleFor(served.cubeType, served.subset)
	) {
		return false;
	}

	setTimerParam('scrambleBucket', scrambleBucketKey(served.cubeType, served.subset));
	commitScramble(served.scramble);
	return true;
}
