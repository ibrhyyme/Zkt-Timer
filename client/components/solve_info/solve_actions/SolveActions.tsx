import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookmarkSimple, FilmStrip, ImageSquare, LinkSimple, PaperPlaneRight, ShareNetwork, Trash } from 'phosphor-react';
import { useDispatch } from 'react-redux';
import Button from '../../common/button/Button';
import IconButton from '../../common/icon_button/IconButton';
import CopyIconButton from '../solve_card/CopyIconButton';
import SendSolveModal from '../send_solve/SendSolveModal';
import PbShareSheet from '../../timer/pb_share/PbShareSheet';
import SolveVideoSheet from './SolveVideoSheet';
import { openProOnlyModal } from '../../common/pro_only/openProOnlyModal';
import { openModal } from '../../../actions/general';
import block from '../../../styles/bem';
import { getApiBase } from '../../../util/api-base';
import { shareContent } from '../../../util/native-plugins';
import { generateSolvesStatsText } from '../../../util/average_text';
import { useMe } from '../../../util/hooks/useMe';
import { isPro, isProEnabled } from '../../../lib/pro';
import { cubeVideoSupported, solveHasCubeVideo } from '../../../util/solve-reel/cube_video';
import { recentMoves } from '../../../util/solve-reel/recent_moves';
import { toastSuccess } from '../../../util/toast';
import { useSavedSolves } from '../../../lib/saved_solves/store';
import { canSaveSolve, setSolveSaved } from '../../../lib/saved_solves/sync';
import { Solve } from '../../../../server/schemas/Solve.schema';

const b = block('solve-card');

interface Props {
	solve: Solve;
	/** Each layout's own rule for who may hand out the link. */
	canShareLink: boolean;
	disabled: boolean;
	editMode: boolean;
	/** The card has something to edit; without it there is no Edit button. */
	editable: boolean;
	/** Title of the native share sheet, "3x3 - 12.34 | Zkt Timer". */
	shareTitle: string;
	toggleEditMode: () => void;
	deleteSolve: () => void;
}

/**
 * The solve card's actions, the same on the normal and the smart card: copy the link, share
 * through the system sheet, send to someone; delete and edit. Bare icons with their names as
 * tooltips, so the row stays quiet and fits a phone on one line. Edit keeps its word because
 * it turns into Save.
 */
export default function SolveActions(props: Props) {
	const { solve, canShareLink, disabled, editMode, editable, shareTitle, toggleEditMode, deleteSolve } = props;
	const { t } = useTranslation();
	const me = useMe();
	const dispatch = useDispatch();
	const [sendOpen, setSendOpen] = useState(false);
	const saved = useSavedSolves().saved.includes(solve.id);

	const solveUrl = getApiBase() + '/solve/' + solve.share_code;

	function handleShare() {
		// The link alone is the copy button's job, so the sheet shares the stats text
		// "View as stats" shows, with the link alongside: shareContent forwards url as its
		// own field to the native Share plugin, and the Web Share API takes both too.
		const statsText = generateSolvesStatsText(t, t('solve_info.single_solve'), solve.time, [solve], true);
		shareContent({ title: shareTitle, text: statsText, url: solveUrl });
	}

	// An old solve opened by someone other than its owner can lack a code (the server only
	// fills one in for the owner); a link to /solve/null would lead nowhere.
	const linkShown = typeof window !== 'undefined' && canShareLink && !!solve.share_code;
	// Only your own solve, because the server refuses to attach anyone else's.
	const sendShown = !!me && solve?.user_id === me.id;

	function openImageShare() {
		dispatch(
			openModal(<PbShareSheet sources={[{ kind: 'single', solves: [solve], time: solve.time, pb: false }]} />, {
				title: t('pb_share.as_image'),
				width: 760,
			})
		);
	}

	function openVideo() {
		const pro = !isProEnabled() || isPro(me);
		// Basic keeps no moves: a video needs a solve made since the app was opened.
		if (!pro && !recentMoves(solve.id)) {
			openProOnlyModal(dispatch, t, 'solve_video');
			return;
		}
		dispatch(openModal(<SolveVideoSheet solve={solve} pro={pro} />, { title: t('solve_reel.as_video'), width: 420 }));
	}

	function toggleSave() {
		setSolveSaved(solve.id, !saved);
		// Where saved solves are kept, told once.
		if (!saved && !localStorage.getItem('zkt_saved_hint')) {
			localStorage.setItem('zkt_saved_hint', '1');
			toastSuccess(t('saved_solves.saved_toast'));
		}
	}

	return (
		<div className={b('actions')}>
			{!disabled && canSaveSolve(solve, me?.id) && (
				<IconButton
					variant="ghost"
					className={b('save', { on: saved })}
					label={t(saved ? 'saved_solves.unsave' : 'saved_solves.save')}
					icon={<BookmarkSimple weight={saved ? 'fill' : 'bold'} />}
					onClick={toggleSave}
				/>
			)}
			{linkShown && (
				<>
					<CopyIconButton
						text={solveUrl}
						label={t('solve_info.share_link')}
						icon={<LinkSimple weight="bold" />}
						toastOnCopy={t('solve_info.link_copied')}
					/>
					<IconButton variant="ghost" label={t('solve_info.share')} icon={<ShareNetwork weight="bold" />} onClick={handleShare} />
				</>
			)}
			{/* Your own solve only: the card carries your name and picture. */}
			{!disabled && (
				<IconButton
					variant="ghost"
					label={t('pb_share.as_image')}
					icon={<ImageSquare weight="bold" />}
					onClick={openImageShare}
				/>
			)}
			{!disabled && !!me && solveHasCubeVideo(solve) && cubeVideoSupported() && (
				<IconButton variant="ghost" label={t('solve_reel.as_video')} icon={<FilmStrip weight="bold" />} onClick={openVideo} />
			)}
			{sendShown && (
				<IconButton
					variant="ghost"
					label={t('solve_info.send_title')}
					icon={<PaperPlaneRight weight="bold" />}
					onClick={() => setSendOpen(true)}
				/>
			)}
			{!disabled && (
				<>
					<IconButton variant="ghost" label={t('solve_info.delete')} icon={<Trash weight="bold" />} onClick={deleteSolve} />
					{editable && (
						<Button
							small
							gray={!editMode}
							primary={editMode}
							text={editMode ? t('solve_info.save') : t('solve_info.edit')}
							onClick={toggleEditMode}
						/>
					)}
				</>
			)}
			{sendOpen && <SendSolveModal solveId={solve.id} onClose={() => setSendOpen(false)} />}
		</div>
	);
}
