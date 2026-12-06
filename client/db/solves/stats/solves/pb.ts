import {emitEvent} from '../../../../util/event_handler';
import jsonStr from 'json-stable-stringify';
import {Solve} from '../../../../../server/schemas/Solve.schema';
import {checkForAveragePBUpdate} from './cache/average_cache';
import {checkForSinglePB} from './cache/single_cache';
import {setLastPb} from '../../../../lib/pb_share/store';
import {SHARE_CARD_AVERAGES} from '../../../../lib/pb_share/source';

export function checkForPB(solve: Solve, isNew: boolean) {
	const updatedSinglePbs = checkForSinglePB(solve);
	const updatedAvgPbs = checkForAveragePBUpdate(solve, isNew);

	// Disqualify items that don't qualify for confetti
	if (!solve.from_timer || !isNew) {
			return;
	}

	const cubeType = solve.cube_type;
	const scrambleSubset = solve.scramble_subset ?? null;

	// We only want PBs that are for this cube type + subset combination
	const pbFilter = jsonStr({
		cube_type: cubeType,
		scramble_subset: scrambleSubset,
		from_timer: true,
	});

	// The badge and confetti are for the Ao5 ("Average of 5 PB"); the timer also warms the Ao12
	// for the share card (timer/helpers/pb.ts), which must not set them off.
	const isAvgPb = updatedAvgPbs.some((pb) => !pb.mean && pb.averageCount === 5 && jsonStr(pb.filterOptions) === pbFilter);
	const isSinglePb = updatedSinglePbs.some((pb) => jsonStr(pb.filterOptions) === pbFilter);


	// The share card offers a single, an Ao5 and an Ao12 (owner, 2026-12-06), whichever this solve broke.
	const shareAverages = [
		...new Set(
			updatedAvgPbs
				.filter((pb) => !pb.mean && SHARE_CARD_AVERAGES.includes(pb.averageCount) && jsonStr(pb.filterOptions) === pbFilter)
				.map((pb) => pb.averageCount)
		),
	].sort((a, b) => a - b);
	if (isSinglePb || shareAverages.length) {
		setLastPb({ solveId: solve.id, single: isSinglePb, averages: shareAverages, cubeType, scrambleSubset });
	}

	if (isSinglePb && isAvgPb) {
		emitEvent('singleAndAvgPbEvent', { cubeType, scrambleSubset });
	} else if (isSinglePb) {
		emitEvent('singlePbEvent', { cubeType, scrambleSubset });
	} else if (isAvgPb) {
		emitEvent('avgPbEvent', { cubeType, scrambleSubset });
	}
}
