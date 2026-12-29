import { useTranslation } from 'react-i18next';
import React from 'react';
import { useDispatch } from 'react-redux';
import './SolveListRow.scss';
import { getTimeString } from '../../../util/time';
import { openModal } from '../../../actions/general';
import SolveInfo from '../../solve_info/SolveInfo';
import Emblem from '../../common/emblem/Emblem';
import { getDateFromNow } from '../../../util/dates';
import Scramble from '../../modules/scramble/ScrambleVisual';
import { getCubeTypeBucketLabel } from '../../../util/cubes/util';
import { useGeneral } from '../../../util/hooks/useGeneral';
import block from '../../../styles/bem';
import Tag from '../../common/tag/Tag';
import { BookmarkSimple } from 'phosphor-react';
import { Solve } from '../../../../server/schemas/Solve.schema';

import Checkbox from '../../common/checkbox/Checkbox';

const b = block('solve-list-row');

interface Props {
	solve: Solve;
	/** Saved by the member: a quiet mark in the corner, the row itself opens the card. */
	saved?: boolean;
	selectionMode?: boolean;
	isSelected?: boolean;
	onToggleSelect?: () => void;
}

export default function SolveListRow(props: Props) {
	const { t } = useTranslation();
	const { solve, saved, selectionMode, isSelected, onToggleSelect } = props;

	const dispatch = useDispatch();
	const mobileMode = useGeneral('mobile_mode');

	// Responsive scramble size: 100px mobile, 130px desktop
	const scrambleSize = mobileMode ? '100px' : '74px';
	function openSolve() {
		if (selectionMode) {
			onToggleSelect && onToggleSelect();
			return;
		}
		dispatch(openModal(<SolveInfo solveId={solve.id} />));
	}

	const time = getTimeString(solve);
	const dnf = solve.dnf;
	const plusTwo = solve.plus_two;
	const scramble = solve.scramble;
	const smart = solve.is_smart_cube;
	const cubeType = getCubeTypeBucketLabel(solve.cube_type, solve.scramble_subset) || 'None';
	const createdAt = getDateFromNow(solve.started_at);
	const visualCubeType = (solve.cube_type === 'wca' && solve.scramble_subset)
		? solve.scramble_subset
		: solve.cube_type;

	let plusTwoEmblem = null;
	let dnfEmblem = null;
	let smartEmblem = null;

	if (plusTwo) {
		plusTwoEmblem = <Tag small text="+2" backgroundColor="orange" />;
	}

	if (dnf) {
		dnfEmblem = <Tag small text="DNF" backgroundColor="red" />;
	}

	if (smart) {
		smartEmblem = <Tag small text={t('solves_page.smart_cube_tag')} />;
	}

	return (
		<div className={b({ selecting: selectionMode, dnf, plusTwo })} onClick={openSolve}>
			{saved && <BookmarkSimple weight="fill" className={b('saved')} aria-label={t('saved_solves.saved')} />}
			{selectionMode && (
				<div
					className={b('checkbox-area')}
					onClick={(e) => {
						e.stopPropagation();
						onToggleSelect && onToggleSelect();
					}}
					style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
				>
					<Checkbox
						text=""
						checked={!!isSelected}
						onChange={() => { }} // Handle by div click
					/>
				</div>
			)}
			<div className={b('left')}>
				<h4 className={b('time', { dnf, plusTwo })}>{time}</h4>
				<div className={b('meta')}>
					<span>{createdAt}</span>
					{smartEmblem}
				</div>
			</div>
			<div className={b('center')}>
				<Emblem text={cubeType} />
			</div>
			<div className={b('scramble')}>
				<div className={b('scramble-body')}>
					<Scramble frontFace still width={scrambleSize} scramble={scramble} cubeType={visualCubeType} />
				</div>
			</div>
			<div className={b('badges')}>
				{dnfEmblem}
				{plusTwoEmblem}
			</div>
		</div>
	);
}
