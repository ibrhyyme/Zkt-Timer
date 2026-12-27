import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch } from 'react-redux';
import Button from '../../common/button/Button';
import { openProOnlyModal } from '../../common/pro_only/openProOnlyModal';
import { useMe } from '../../../util/hooks/useMe';
import { canShareImage, shareImage } from '../../../util/save-file';
import { saveVideoToGallery } from '../../../util/media-saver';
import { CubeVideoError, makeCubeVideo } from '../../../util/solve-reel/cube_video';
import { toastError } from '../../../util/toast';
import { Solve } from '../../../../server/schemas/Solve.schema';
import block from '../../../styles/bem';
import './SolveVideoSheet.scss';

const b = block('solve-video');

interface Props {
	solve: Solve;
	pro: boolean;
}

/** Makes the solve's cube video as it opens, then shows it to share or save. Closing it stops the work. */
export default function SolveVideoSheet({ solve, pro }: Props) {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const me = useMe();
	const [percent, setPercent] = useState(0);
	const [video, setVideo] = useState<Blob | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [saved, setSaved] = useState(false);

	useEffect(() => {
		const abort = new AbortController();
		makeCubeVideo(solve, {
			me,
			pro,
			signal: abort.signal,
			onProgress: (p) => !abort.signal.aborted && setPercent(Math.round(p * 100)),
		})
			.then((blob) => !abort.signal.aborted && setVideo(blob))
			.catch((e) => {
				if (abort.signal.aborted) return;
				console.warn('[solve-video] failed', e);
				const reason = e instanceof CubeVideoError ? e.reason : null;
				setProblem(reason === 'offline' ? 'solve_info.moves_need_connection' : reason === 'no_moves' ? 'solve_reel.no_moves' : 'solve_reel.failed');
			});
		return () => abort.abort();
	}, []);

	const url = useMemo(() => (video ? URL.createObjectURL(video) : null), [video]);
	useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

	const fileName = `zkt-timer-${solve.id.slice(0, 8)}.mp4`;

	async function save() {
		setSaving(true);
		const result = await saveVideoToGallery(video, fileName);
		setSaving(false);
		if (result === 'saved' || result === 'downloaded') setSaved(true);
		else if (result === 'failed' || result === 'denied') toastError(t('solve_reel.save_failed'));
	}

	if (problem) {
		return (
			<p className={b('problem')} role="alert">
				{t(problem)}
			</p>
		);
	}

	return (
		<div className={b()}>
			<div className={b('frame')}>
				{url ? (
					// Muted, so it can start by itself; the controls turn the sound on.
					<video className={b('player')} src={url} controls autoPlay muted playsInline />
				) : (
					<div className={b('making')}>
						<div className={b('label')}>{t('solve_reel.preparing')}</div>
						<div
							className={b('bar')}
							role="progressbar"
							aria-label={t('solve_reel.preparing')}
							aria-valuemin={0}
							aria-valuemax={100}
							aria-valuenow={percent}
						>
							<div className={b('fill')} style={{ width: `${percent}%` }} />
						</div>
						<div className={b('percent')}>{percent}%</div>
					</div>
				)}
			</div>
			<div className={b('actions')}>
				{canShareImage() && (
					<Button primary large fullWidth disabled={!video} text={t('solve_reel.share')} onClick={() => void shareImage(video, fileName)} />
				)}
				<Button
					primary={!canShareImage()}
					gray={canShareImage()}
					large
					fullWidth
					loading={saving}
					disabled={!video || saving || saved}
					text={t(saved ? 'solve_reel.saved' : 'solve_reel.save')}
					onClick={() => void save()}
				/>
			</div>
			{!pro && (
				<button type="button" className={b('upsell')} onClick={() => openProOnlyModal(dispatch, t, 'solve_reel')}>
					{t('solve_reel.pro_phases')}
				</button>
			)}
		</div>
	);
}
