import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './PbCard.scss';
import { getTimeString } from '../../../util/time';
import { formatShortDate } from '../../../util/locale_format';
import Scramble from '../../modules/scramble/ScrambleVisual';
import SolveInfo from '../../solve_info/SolveInfo';
import { getBucketShortLabel, getCubeTypeInfoById } from '../../../util/cubes/util';
import block from '../../../styles/bem';
import { PublicUserAccount, TopAverage, TopSolve } from '../../../@types/generated/graphql';
import { useDispatch } from 'react-redux';
import { openModal } from '../../../actions/general';
import HistoryModal from '../../modules/history/history_modal/HistoryModal';
import Tag from '../../common/tag/Tag';
import { getAverage } from '../../../db/solves/stats/solves/average/average';
import { fetchSolve } from '../../../db/solves/query';
import Button from '../../common/button/Button';
import { gql, useMutation } from '@apollo/client';
import { toastError } from '../../../util/toast';
import { useMe } from '../../../util/hooks/useMe';
import { Solve } from '../../../../server/schemas/Solve.schema';

const b = block('profile-pb-card');

const DELETE_TOP_SOLVE_MUTATION = gql`
	mutation Mutation($id: String) {
		deleteTopSolve(id: $id) {
			id
		}
	}
`;

const DELETE_TOP_AVERAGE_MUTATION = gql`
	mutation Mutation($id: String) {
		deleteTopAverage(id: $id) {
			id
		}
	}
`;

type deleteVarInput = {
	id: string;
};

interface Props {
	solves: Solve[];
	user: PublicUserAccount;
	topRecord: TopSolve | TopAverage;
}

export default function PbCard(props: Props) {
	const { solves, user, topRecord } = props;

	const single = solves.length === 1;
	const firstSolve = solves[0];
	const scramble = firstSolve.scramble;

	const dispatch = useDispatch();
	const { t, i18n } = useTranslation();
	const me = useMe();
	const [deleted, setDeleted] = useState(false);

	const [deleteSolveMut, deleteSolveMutData] = useMutation<{ deleteTopSolve: TopSolve }, deleteVarInput>(
		DELETE_TOP_SOLVE_MUTATION
	);
	const [deleteAvgMut, deleteAvgMutData] = useMutation<{ deleteTopSolve: TopAverage }, deleteVarInput>(
		DELETE_TOP_AVERAGE_MUTATION
	);

	const cubeType = useMemo(() => getCubeTypeInfoById(firstSolve.cube_type), []);
	const time = useMemo(() => {
		if (single) {
			return firstSolve.time;
		}
		return getAverage(solves);
	}, []);

	const createdAt = solves[solves.length - 1].started_at;

	function openSolve() {
		if (single) {
			dispatch(openModal(<SolveInfo disabled solveId={firstSolve.id} />));
		} else {
			// The window exports the solves with their notes. Those come only with a member's own
			// records, and not in a page the server rendered, so this device fills them in.
			const withNotes = solves.map((solve) => ({ ...solve, notes: solve.notes ?? fetchSolve(solve.id)?.notes }));
			dispatch(
				openModal(
					<HistoryModal solves={withNotes} time={time} description={`Average of ${solves.length} by ${user.username}`} />
				)
			);
		}
	}

	async function deletePb(e) {
		e.preventDefault();
		e.stopPropagation();

		try {
			if (single) {
				await deleteSolveMut({
					variables: {
						id: topRecord.id,
					},
				});
			} else {
				await deleteAvgMut({
					variables: {
						id: topRecord.id,
					},
				});
			}

			setDeleted(true);
		} catch (e) {
			toastError(e);
		}
	}

	if (deleted) {
		return null;
	}

	let actions = null;
	if (me?.id === user.id) {
		actions = (
			<div className={b('actions')}>
				<Button
					loading={deleteAvgMutData.loading || deleteSolveMutData.loading}
					text={t('profile.remove')}
					danger
					flat
					onClick={deletePb}
				/>
			</div>
		);
	}

	if (!cubeType) {
		return null;
	}

	return (
		<div className={b()} onClick={openSolve}>
			{actions}
			<div className={b('time')}>
				<span>{getTimeString(time, 2)}</span>
				<span>{formatShortDate(createdAt, i18n.language)}</span>
			</div>
			<div className={b('scramble')}>
				<div className={b('scramble-visual')}>
					<Scramble frontFace still scramble={scramble} cubeType={cubeType.id} />
				</div>
				<Tag large text={`${getBucketShortLabel(firstSolve.cube_type, firstSolve.scramble_subset)} ${single ? t('profile.single') : t('profile.average')}`} />
			</div>
		</div>
	);
}
