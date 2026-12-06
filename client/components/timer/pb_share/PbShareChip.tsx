import React from 'react';
import { useDispatch } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { ShareNetwork, Trophy } from 'phosphor-react';
import block from '../../../styles/bem';
import { openModal } from '../../../actions/general';
import { PbShareRecord } from '../../../lib/pb_share/store';
import { ShareCardSource } from '../../../lib/pb_share/source';
import { fetchSolve } from '../../../db/solves/query';
import { getAveragePB } from '../../../db/solves/stats/solves/average/average_pb';
import PbShareSheet from './PbShareSheet';
import './PbShareChip.scss';

const b = block('pb-share-chip');

/**
 * Takes the diff's place under the digits after a PB (SolveDiff.tsx) until the next solve: the
 * PB badge fades in three seconds and lets presses through, so it cannot carry a button. Like
 * the warm-up chip, only the button takes a press; the rest passes through to the timer.
 */
export default function PbShareChip({ record }: { record: PbShareRecord }) {
	const { t } = useTranslation();
	const dispatch = useDispatch();

	function open() {
		// Read at the press, so a penalty given since the solve is on the card.
		const sources: ShareCardSource[] = [];
		const solve = record.single ? fetchSolve(record.solveId) : null;
		if (solve) sources.push({ kind: 'single', solves: [solve], time: solve.time, pb: true });
		for (const count of record.averages) {
			const pb = getAveragePB(
				{ cube_type: record.cubeType, scramble_subset: record.scrambleSubset, from_timer: true },
				count
			);
			if (pb) sources.push({ kind: 'average', solves: pb.solves, time: pb.time, pb: true });
		}
		dispatch(openModal(<PbShareSheet sources={sources} />, { title: t('pb_share.title'), width: 760 }));
	}

	return (
		<div className={b()}>
			<span className={b('info')}>
				<Trophy weight="fill" className={b('icon')} />
				<span>PB</span>
			</span>
			<button type="button" className={b('share')} onClick={open}>
				<ShareNetwork weight="bold" />
				{t('pb_share.chip_share')}
			</button>
		</div>
	);
}
