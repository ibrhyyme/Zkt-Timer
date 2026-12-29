import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookmarkSimple, Check } from 'phosphor-react';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import Tag from '../../common/tag/Tag';
import Scramble from '../../modules/scramble/ScrambleVisual';
import { IModalProps } from '../../common/modal/Modal';
import { getBucketShortLabel } from '../../../util/cubes/util';
import { getLongDate } from '../../../util/dates';
import { getTimeString } from '../../../util/time';
import { getGqlErrorMessage } from '../../../util/gql-error';
import { isConnectivityError } from '../../../util/offline-replay';
import { toastError } from '../../../util/toast';
import { useSavedSolves } from '../../../lib/saved_solves/store';
import { chooseProfileSolves } from '../../../lib/saved_solves/sync';
import { MAX_PROFILE_SOLVES } from '../../../../shared/saved_solves';
import { Solve } from '../../../../server/schemas/Solve.schema';
import { useChosenSolves } from './useChosenSolves';
import './FavoriteSolves.scss';

const b = block('pick-favorites');

interface Props extends IModalProps {
	/** The solves on the profile now: they stay in the list even when this device does not hold them. */
	shown: Solve[];
}

export default function PickFavoriteSolves({ shown, onComplete }: Props) {
	const { t } = useTranslation();
	const { saved, profile } = useSavedSolves();
	const [draft, setDraft] = useState<string[] | null>(null);
	// Pressing a fourth says why nothing happened, until something changes.
	const [refused, setRefused] = useState(false);
	const [sending, setSending] = useState(false);
	// One removed or deleted while this window is open leaves the choice.
	const picked = (draft ?? profile).filter((id) => saved.includes(id));
	const full = picked.length >= MAX_PROFILE_SOLVES;
	const { find, failed } = useChosenSolves(profile, shown);
	// A chosen solve keeps its row even when it cannot be drawn, or it could not be taken off.
	const rows = saved.map((id) => ({ id, solve: find(id) })).filter(({ id, solve }) => solve || profile.includes(id));

	function toggle(id: string) {
		if (picked.includes(id)) {
			setRefused(false);
			setDraft(picked.filter((p) => p !== id));
		} else if (full) {
			setRefused(true);
		} else {
			setDraft([...picked, id]);
		}
	}

	async function send() {
		setSending(true);
		try {
			await chooseProfileSolves(picked);
			onComplete?.();
		} catch (error) {
			setSending(false);
			toastError(
				isConnectivityError(error) ? t('offline.requires_connection') : getGqlErrorMessage(error, t, 'cubes.error_generic')
			);
		}
	}

	if (!rows.length) {
		return (
			<div className={b('empty')}>
				<BookmarkSimple weight="bold" />
				<h3>{t('saved_solves.empty_title')}</h3>
				<p>{t('saved_solves.empty_text')}</p>
			</div>
		);
	}

	return (
		<div className={b()}>
			<div className={b('list')}>
				{rows.map(({ id, solve }) => {
					const on = picked.includes(id);
					return (
						<button
							key={id}
							type="button"
							role="checkbox"
							aria-checked={on}
							className={b('row', { on, blocked: full && !on })}
							onClick={() => toggle(id)}
						>
							<span className={b('tick')}>{on && <Check weight="bold" />}</span>
							{solve ? (
								<>
									<span className={b('time')}>{getTimeString(solve)}</span>
									<span className={b('info')}>
										<Tag small neutral text={getBucketShortLabel(solve.cube_type, solve.scramble_subset)} />
										<span className={b('date')}>{getLongDate(Number(solve.started_at))}</span>
									</span>
									<span className={b('visual')}>
										<Scramble
											frontFace
											still
											width="44px"
											scramble={solve.scramble}
											cubeType={solve.cube_type === 'wca' && solve.scramble_subset ? solve.scramble_subset : solve.cube_type}
										/>
									</span>
								</>
							) : (
								<span className={b('date')}>{failed(id) ? t('trainer.sets.load_error') : '...'}</span>
							)}
						</button>
					);
				})}
			</div>
			<div className={b('footer')}>
				<span className={b('count', { refused })} role="status">
					{refused ? t('saved_solves.pick_full') : t('saved_solves.pick_count', { n: picked.length, max: MAX_PROFILE_SOLVES })}
				</span>
				<Button
					primary
					loading={sending}
					disabled={!picked.length && !profile.length}
					text={t(!picked.length && profile.length ? 'saved_solves.pick_clear' : 'saved_solves.pick_done')}
					onClick={send}
				/>
			</div>
		</div>
	);
}
