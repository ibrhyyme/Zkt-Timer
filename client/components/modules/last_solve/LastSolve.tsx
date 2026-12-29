import React, { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import './LastSolve.scss';
import { useDispatch } from 'react-redux';
import { Info, Trash } from 'phosphor-react';
import { openModal } from '../../../actions/general';
import SolveInfo from '../../solve_info/SolveInfo';
import { getTimeString } from '../../../util/time';
import { fetchLastSolve, fetchSolve, FilterSolvesOptions } from '../../../db/solves/query';
import { toggleDnfSolveDb, togglePlusTwoSolveDb } from '../../../db/solves/operations';
import { deleteSolveDb } from '../../../db/solves/update';
import { useWarmup, warmupLocksSolve } from '../../../lib/warmup/store';
import block from '../../../styles/bem';
import { useSolveDb } from '../../../util/hooks/useSolveDb';
import { getCubeTypeBucketLabel } from '../../../util/cubes/util';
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
		return <div className={b({ empty: true })}>{t('timer_modules.no_solves_yet')}</div>;
	}

	const editLocked = warmupLocksSolve(warmup, lastSolve.id);

	const dnf = lastSolve.dnf;
	const plusTwo = lastSolve.plus_two;
	const time = getTimeString(lastSolve.time);
	// A WCA solve is named by its event, as on the solve card.
	const cubeTypeName = getCubeTypeBucketLabel(lastSolve.cube_type, lastSolve.scramble_subset);
	// "3x3 CFOP > Last slot + last layer" wraps in a narrow module, up to 42 letters in some languages.
	const longName = cubeTypeName.length > 30;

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
			<div className={b('card')}>
				<div className={b('result', { longName })}>
					{/* The digits take the size their count leaves room for, see the stylesheet. */}
					<div className={b('time', { dnf, plusTwo })} style={{ '--chars': time.length } as CSSProperties}>
						{time}
					</div>
					<div className={b('type')}>{cubeTypeName}</div>
				</div>

				<div className={b('actions')}>
					<div className={b('group')}>
						<Button small gray text="+2" onClick={plusTwoAction} warning={plusTwo} disabled={editLocked} />
						<Button small gray text="DNF" onClick={dnfAction} danger={dnf} disabled={editLocked} />
					</div>
					<div className={b('group')}>
						<Button small transparent icon={<Info weight="bold" />} onClick={showSolveInfo} />
						<Button
							small
							transparent
							iconFirst
							className={b('delete')}
							icon={<Trash weight="bold" />}
							title={t('timer_modules.delete_solve')}
							text={t('solve_info.delete')}
							onClick={deleteAction}
							disabled={editLocked}
						/>
					</div>
				</div>
			</div>
		</div>
	);
}

export default LastSolve;
