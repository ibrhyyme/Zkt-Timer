import React from 'react';
import {useTranslation} from 'react-i18next';
import {useHistory} from 'react-router-dom';
import {useDispatch} from 'react-redux';
import {closeModal} from '../../../actions/general';
import {Crown, Check, ArrowRight} from 'phosphor-react';
import block from '../../../styles/bem';
import Button from '../button/Button';
import FeatureVideo from '../feature_video/FeatureVideo';
import './ProOnlyModal.scss';

const b = block('pro-only-modal');

// `advanced_stats` used to sit here, but nothing gates it: the stats blocks are open
// to everyone and only the module customization editor is Pro. Sell that instead.
const DEFAULT_HIGHLIGHTS = ['sync', 'themes', 'stats_customize'] as const;

// Keyed by the `featureKey` callers pass. Where a key matches a registry entry in
// client/lib/pro_features.ts, the two must stay spelled the same: `record_alerts` was
// called `competition_watch` here while the Pro page called it `record_alerts`, and
// nothing connected them. The same drift hit `trainer` (the Trainer passes
// `trainer_smart_cube`) and `magnet_start` had copy but no list, so both upsells showed
// the generic sync-and-themes pitch. A key a caller passes needs an entry here and a
// `pro.modal.<key>` block in every locale. The data-import entry is gone with the
// feature, which turned out not to be gated on either side.
const FEATURE_HIGHLIGHTS: Record<string, readonly string[]> = {
	room_music: ['music_youtube', 'music_friends', 'music_unlimited'],
	room_climate: ['climate_remote', 'climate_effects', 'climate_readable'],
	leaderboard: ['leaderboard_publish', 'leaderboard_profile', 'leaderboard_compete'],
	smart_cube: ['smart_analysis', 'smart_steps', 'smart_animation'],
	themes: ['themes_six', 'themes_colors', 'themes_atmosphere'],
	stats: ['stats_blocks', 'stats_charts', 'stats_customize'],
	trainer_smart_cube: ['trainer_ble', 'trainer_feedback', 'trainer_speed'],
	trainer_pdf: ['pdf_professional', 'pdf_alternatives', 'pdf_stats'],
	competition_follow: ['follow_realtime', 'follow_limit'],
	record_alerts: ['watch_records', 'watch_scope', 'watch_push'],
	slam_to_stop: ['slam_drop', 'slam_calibrate', 'slam_stackmat'],
	magnet_start: ['magnet_lift', 'magnet_drop', 'magnet_setup'],
	watch_timer: ['watch_lift', 'watch_stop', 'watch_alone'],
	solve_reel: ['reel_phases', 'reel_tps', 'reel_signature'],
};

// The Pro page's clips (public/pro/<name>.mp4) for the upsells that have one. The clip
// takes the crown's place: watching the feature work sells it better than three lines.
// `smart_cube` opens from the smart cube case stats; its clip is the analysis.
const FEATURE_VIDEOS: Record<string, string> = {
	magnet_start: 'magnet-timer',
	watch_timer: 'watch-timer',
	smart_cube: 'smart-cube-analysis',
};

interface Props {
	featureKey?: string;
}

export default function ProOnlyModal({featureKey}: Props) {
	const {t} = useTranslation();
	const history = useHistory();
	const dispatch = useDispatch();

	const highlights = featureKey && FEATURE_HIGHLIGHTS[featureKey]
		? FEATURE_HIGHLIGHTS[featureKey]
		: DEFAULT_HIGHLIGHTS;

	const title = featureKey
		? t(`pro.modal.${featureKey}.title`, {defaultValue: t('pro.feature_title')})
		: t('pro.feature_title');

	const description = featureKey
		? t(`pro.modal.${featureKey}.desc`, {defaultValue: t('pro.feature_description')})
		: t('pro.feature_description');

	const video = featureKey ? FEATURE_VIDEOS[featureKey] : undefined;

	function handleUpgrade() {
		dispatch(closeModal());
		history.push('/pro');
	}

	return (
		<div className={b({video: !!video})}>
			{video ? (
				<div className={b('video')}>
					<FeatureVideo name={video} label={title} />
				</div>
			) : (
				<div className={b('icon')}>
					<Crown weight="fill" />
				</div>
			)}

			<h2 className={b('title')}>{title}</h2>
			<p className={b('desc')}>{description}</p>

			<div className={b('highlights')}>
				{highlights.map((key) => (
					<div key={key} className={b('highlight')}>
						<Check weight="bold" />
						<span>{t(`pro.highlights.${key}`)}</span>
					</div>
				))}
			</div>

			<Button
				primary
				large
				fullWidth
				noMargin
				text={t('pro.upgrade_button')}
				icon={<ArrowRight weight="bold" />}
				onClick={handleUpgrade}
			/>
		</div>
	);
}
