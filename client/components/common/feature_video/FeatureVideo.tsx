import React, {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {ArrowCounterClockwise, Play} from 'phosphor-react';
import block from '../../../styles/bem';
import {landingAsset} from '../../../util/api-base';
import './FeatureVideo.scss';

const b = block('feature-video');

interface Props {
	/** File name in public/pro/ without extension: `<name>.mp4` and its poster `<name>.webp`. */
	name: string;
	/** What the clip shows, for screen readers. */
	label: string;
}

type PlayState = 'idle' | 'playing' | 'ended';

/**
 * A short silent clip of a Pro feature (Pro page showcase, Pro upsell modal). It plays once when most of it is on screen and
 * stops on its last frame; nothing loops, so an idle page draws nothing. Under reduced
 * motion it waits for a tap. The files sit in public/pro/, which the native bundle leaves
 * out: the app fetches them from the site (landingAsset), so OTA updates stay small.
 */
export default function FeatureVideo(props: Props) {
	const {name, label} = props;
	const {t} = useTranslation();
	const ref = useRef<HTMLVideoElement>(null);
	const [state, setState] = useState<PlayState>('idle');

	useEffect(() => {
		const video = ref.current;
		if (!video) return;
		// React does not write `muted` into server HTML; a play() call needs it set.
		video.muted = true;
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

		const observer = new IntersectionObserver(
			([entry]) => {
				if (!entry.isIntersecting) {
					video.pause();
				} else if (!video.ended) {
					video.play().catch(() => {});
				}
			},
			{threshold: 0.6}
		);
		observer.observe(video);
		return () => observer.disconnect();
	}, []);

	function handlePlay() {
		const video = ref.current;
		if (!video) return;
		if (video.ended) video.currentTime = 0;
		video.play().catch(() => {});
	}

	return (
		<div className={b()}>
			<video
				ref={ref}
				className={b('media')}
				src={landingAsset(`/public/pro/${name}.mp4`)}
				poster={landingAsset(`/public/pro/${name}.webp`)}
				aria-label={label}
				muted
				playsInline
				preload="none"
				disablePictureInPicture
				onPlay={() => setState('playing')}
				onPause={(e) => setState(e.currentTarget.ended ? 'ended' : 'idle')}
				onEnded={() => setState('ended')}
			/>
			{state !== 'playing' && (
				<button
					type="button"
					className={b('button')}
					onClick={handlePlay}
					aria-label={state === 'ended' ? t('pro_page.video_replay') : t('pro_page.video_play')}
				>
					{state === 'ended' ? <ArrowCounterClockwise weight="bold" /> : <Play weight="fill" />}
				</button>
			)}
		</div>
	);
}
