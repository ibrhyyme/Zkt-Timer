import confetti from 'canvas-confetti';
import { useEventListener } from '../../../util/event_handler';
import { ITimerContext } from '../Timer';
import { getSinglePB } from '../../../db/solves/stats/solves/single/single_pb';
import { getAveragePB } from '../../../db/solves/stats/solves/average/average_pb';
import { FilterSolvesOptions, fetchSolveCount } from '../../../db/solves/query';
import { displayTimerAlert } from './notification';
import { getCubeTypeInfoById } from '../../../util/cubes/util';
import { getSetting } from '../../../db/settings/query';
import { hapticNotification, requestInAppReview } from '../../../util/native-plugins';
import i18n from '../../../i18n/i18n';

export type PbKind = 'single' | 'average' | 'single_and_average';

/** Translation key of the badge text for each PB event (timer_pb.* in the locale files). */
export function pbMessageKey(kind: PbKind): string {
	return `timer_pb.${kind}`;
}

function pbMessage(kind: PbKind, cube: string): string {
	return i18n.t(pbMessageKey(kind), { cube });
}

const REVIEW_MIN_SOLVES = 50;
const REVIEW_MIN_AGE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Whether this person knows the app well enough to be asked for a rating: 50 solves made
 * here, the first of them at least 3 days ago. The second solve ever can already be a PB,
 * and the stores only show the prompt a few times a year. Imported solves (bulk) don't
 * count: a csTimer import would pass both on day one.
 */
function isReadyForReview(): boolean {
	const own: FilterSolvesOptions = { from_timer: true, bulk: { $ne: true } };
	return (
		fetchSolveCount(own) >= REVIEW_MIN_SOLVES &&
		fetchSolveCount({ ...own, started_at: { $lte: Date.now() - REVIEW_MIN_AGE_MS } }) > 0
	);
}

let lastConfetti: Date = null;

// Called on every Timer render, so it is a hook in all but name: the listeners below
// must be registered on every call, which is why `ignorePbEvents` is checked inside
// them instead of returning early before them.
export function listenForPbEvents(context: ITimerContext) {
	const ignore = !!context.ignorePbEvents;

	// In case the user doesn't have Quick Stats selected, we need to fetch the single and average PB so that it can be
	// find in the cache
	//
	// Deliberately on every render rather than memoized: checkForPB only compares against
	// cached entries, and saving a solve drops the avg_pb entry (and the single_pb one on
	// a new PB), so the warm-up has to run again after each save. When the entry is
	// still cached these two calls are cache lookups.
	if (!ignore) {
		const pbFilter: FilterSolvesOptions = {
			cube_type: context.cubeType,
			scramble_subset: context.scrambleSubset ?? null,
			from_timer: true,
		};

		getSinglePB(pbFilter);
		getAveragePB(pbFilter, 5);
		// The share card offers an Ao12 PB too (db/solves/stats/solves/pb.ts).
		getAveragePB(pbFilter, 12);
	}

	function getPbDisplayName(cubeType: string, scrambleSubset: string | null): string {
		const displayId = (cubeType === 'wca' && scrambleSubset) ? scrambleSubset : cubeType;
		return getCubeTypeInfoById(displayId)?.name || displayId;
	}

	function pbEventCallback(msg: string, cubeTypeName: string) {
		triggerConfetti();
		hapticNotification('success');
		displayTimerAlert({
			text: msg,
			backgroundColor: 'green',
		});
		// A PB is a happy moment to ask for a rating (at most once per session). The solves are
		// counted after the wait, away from the stop of the timer.
		setTimeout(() => {
			if (isReadyForReview()) requestInAppReview();
		}, 3000);
	}

	useEventListener(
		'singlePbEvent',
		({ cubeType: ct, scrambleSubset }) => {
			if (ignore) return;
			const name = getPbDisplayName(ct, scrambleSubset);
			pbEventCallback(pbMessage('single', name), name);
		},
		[context.cubeType]
	);

	useEventListener(
		'avgPbEvent',
		({ cubeType: ct, scrambleSubset }) => {
			if (ignore) return;
			const name = getPbDisplayName(ct, scrambleSubset);
			pbEventCallback(pbMessage('average', name), name);
		},
		[context.cubeType]
	);

	useEventListener(
		'singleAndAvgPbEvent',
		({ cubeType: ct, scrambleSubset }) => {
			if (ignore) return;
			const name = getPbDisplayName(ct, scrambleSubset);
			pbEventCallback(pbMessage('single_and_average', name), name);
		},
		[context.cubeType]
	);
}

export function triggerConfetti() {
	const pbConfetti = getSetting('pb_confetti');
	if (!pbConfetti) {
		return;
	}

	const duration = 1000;
	if (lastConfetti && new Date().getTime() - lastConfetti.getTime() < duration / 2) {
		return;
	}

	lastConfetti = new Date();
	const defaults = { startVelocity: 40, spread: 190, ticks: 50, zIndex: 10000, particleCount: 50 };

	function randomInRange(min, max) {
		return Math.random() * (max - min) + min;
	}

	confetti({
		...defaults,
		origin: { x: randomInRange(0.1, 0.3), y: randomInRange(0.1, 0.3) },
	});
	confetti({
		...defaults,
		origin: { x: randomInRange(0.3, 0.7), y: randomInRange(0.3, 0.7) },
	});
	confetti({
		...defaults,
		origin: { x: randomInRange(0.7, 0.9), y: randomInRange(0.7, 0.9) },
	});
}
