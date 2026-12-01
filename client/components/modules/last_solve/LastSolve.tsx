import React from 'react';
import { useTranslation } from 'react-i18next';
import './LastSolve.scss';
import { useDispatch } from 'react-redux';
import { Info } from 'phosphor-react';
import { openModal } from '../../../actions/general';
import SolveInfo from '../../solve_info/SolveInfo';
import Scramble from '../scramble/ScrambleVisual';
import { getTimeString } from '../../../util/time';
import { fetchLastSolve, fetchSolve, FilterSolvesOptions } from '../../../db/solves/query';
import { toggleDnfSolveDb, togglePlusTwoSolveDb } from '../../../db/solves/operations';
import { deleteSolveDb } from '../../../db/solves/update';
import { useWarmup, warmupLocksSolve } from '../../../lib/warmup/store';
import block from '../../../styles/bem';
import { useSolveDb } from '../../../util/hooks/useSolveDb';
import { getCubeTypeInfoById } from '../../../util/cubes/util';
import Button from '../../common/button/Button';

const b = block('last-solve');

interface Props {
	filterOptions: FilterSolvesOptions;
}

function LastSolve(props: Props) {
	const { t } = useTranslation();
	const dispatch = useDispatch();

	useSolveDb();
	// In warm-up mode the card shows an older, real solve; a +2 meant for the warm-up must not hit it.
	// A warm-up solve that was saved (button or auto-save) is the card's own solve, so it unlocks.
	const warmup = useWarmup();

	const { filterOptions } = props;
	const lastSolve = fetchLastSolve(filterOptions);

	if (!lastSolve) {
		return null;
	}

	const editLocked = warmupLocksSolve(warmup, lastSolve.id);

	const dnf = lastSolve.dnf;
	const plusTwo = lastSolve.plus_two;
	const cubeType = lastSolve.cube_type;
	const scramble = lastSolve.scramble;

	const time = getTimeString(lastSolve.time);
	const cubeTypeName = getCubeTypeInfoById(cubeType).name;

	function plusTwoAction() {
		const dbSolve = fetchSolve(lastSolve.id);
		togglePlusTwoSolveDb(dbSolve);
	}

	function dnfAction() {
		const dbSolve = fetchSolve(lastSolve.id);
		toggleDnfSolveDb(dbSolve);
	}

	function showSolveInfo() {
		dispatch(openModal(<SolveInfo solveId={lastSolve.id} />, { width: 1000 }));
	}

	function deleteAction() {
		const dbSolve = fetchSolve(lastSolve.id);
		deleteSolveDb(dbSolve);
	}

	return (
		<div className={b()}>
			<div className={b('top')}>
				<div className={b('time', { dnf, plusTwo })}>
					<h5>{t('timer_modules.last_solve')}</h5>
					<h4>{time}</h4>
					<h6>{cubeTypeName}</h6>
				</div>
				<div className={b('scramble')}>
					<Scramble frontFace still width="70px" scramble={scramble} cubeType={cubeType} />
				</div>
			</div>

			<div className={b('actions')}>
				<div>
					<Button gray icon={<Info weight="bold" />} onClick={showSolveInfo} />
					<Button gray text="+2" onClick={plusTwoAction} warning={plusTwo} disabled={editLocked} />
					<Button gray text="DNF" onClick={dnfAction} danger={dnf} disabled={editLocked} />
				</div>
				<div>
					<Button danger flat title={t('timer_modules.delete_solve')} text={t('solve_info.delete')} onClick={deleteAction} disabled={editLocked} />
				</div>
			</div>
		</div>
	);
}

export default LastSolve;
