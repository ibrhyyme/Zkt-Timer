import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch } from 'react-redux';
import { BookmarkSimple, PencilSimple } from 'phosphor-react';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import Tag from '../../common/tag/Tag';
import Scramble from '../../modules/scramble/ScrambleVisual';
import SolveInfo from '../../solve_info/SolveInfo';
import { openModal } from '../../../actions/general';
import { fetchSolve } from '../../../db/solves/query';
import { useSolveDb } from '../../../util/hooks/useSolveDb';
import { getBucketShortLabel } from '../../../util/cubes/util';
import { getLongDate } from '../../../util/dates';
import { getTimeString } from '../../../util/time';
import { useSavedSolves } from '../../../lib/saved_solves/store';
import { refreshSavedSolves } from '../../../lib/saved_solves/sync';
import { Solve } from '../../../../server/schemas/Solve.schema';
import PickFavoriteSolves from './PickFavoriteSolves';
import { useChosenSolves } from './useChosenSolves';
import './FavoriteSolves.scss';

const b = block('favorite-solves');

interface Props {
	own: boolean;
	/** The chosen solves as the server gave them with the profile. */
	solves?: Solve[];
}

/**
 * Up to three saved solves the member chose to show. A visitor sees nothing until something is
 * chosen; the member sees where to choose.
 */
export default function FavoriteSolves({ own, solves = [] }: Props) {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	useSolveDb();
	const { userId, profile } = useSavedSolves();

	// The choice may have been made on another device a moment ago.
	useEffect(() => {
		if (own) void refreshSavedSolves({ force: true });
	}, [own]);

	// The member's own list follows this device's choice.
	const { find } = useChosenSolves(own ? profile : [], solves);
	const shown = own && userId ? profile.map(find).filter(Boolean) : solves;

	if (!own && !shown.length) return null;

	function pick() {
		dispatch(
			openModal(<PickFavoriteSolves shown={shown} />, {
				title: t('saved_solves.profile_title'),
				description: t('saved_solves.pick_text'),
				width: 520,
			})
		);
	}

	return (
		<section className={b()}>
			<div className={b('head')}>
				<h3 className={b('title')}>{t('saved_solves.profile_title')}</h3>
				{own && shown.length > 0 && (
					<Button small gray icon={<PencilSimple weight="bold" />} text={t('saved_solves.change')} onClick={pick} />
				)}
			</div>
			{shown.length ? (
				<div className={b('list')}>
					{shown.map((solve) => (
						<button
							key={solve.id}
							type="button"
							className={b('card')}
							// Edits change this device's copy, so a solve that has none here only opens to look at.
							onClick={() => dispatch(openModal(<SolveInfo disabled={!own || !fetchSolve(solve.id)} solveId={solve.id} />))}
						>
							<span className={b('main')}>
								<span className={b('time')}>{getTimeString(solve)}</span>
								<span className={b('date')}>{getLongDate(Number(solve.started_at))}</span>
								<span className={b('tags')}>
									<Tag small neutral text={getBucketShortLabel(solve.cube_type, solve.scramble_subset)} />
									{solve.is_smart_cube && <Tag small neutral text={t('solves_page.smart_cube_tag')} />}
								</span>
							</span>
							<span className={b('visual')}>
								<Scramble
									frontFace
									still
									width="84px"
									scramble={solve.scramble}
									cubeType={solve.cube_type === 'wca' && solve.scramble_subset ? solve.scramble_subset : solve.cube_type}
								/>
							</span>
						</button>
					))}
				</div>
			) : (
				<div className={b('empty')}>
					<p>{t('saved_solves.profile_empty')}</p>
					<Button primary icon={<BookmarkSimple weight="bold" />} text={t('saved_solves.choose')} onClick={pick} />
				</div>
			)}
		</section>
	);
}
