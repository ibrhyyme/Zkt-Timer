import React, {useEffect, useRef} from 'react';
import {onVisibilityChange} from '../../util/app-visibility';
import block from '../../styles/bem';
import {CloseButton} from '../common/icon_button/IconButton';
import './AnnouncementMediaViewer.scss';

const b = block('announcement-viewer');

interface Props {
	imageUrl?: string;
	videoUrl?: string;
	/** Seconds into the video, so it goes on from where the small one was. */
	startAt?: number;
	sound?: boolean;
	/** Handed over by the shared Modal. */
	onClose?: () => void;
}

/**
 * The announcement's picture or video over the whole screen. A page of our own, not the browser's
 * full screen: Android's WebView has none, and the phone's back button closes this one.
 */
export default function AnnouncementMediaViewer(props: Props) {
	const {imageUrl, videoUrl, startAt, sound, onClose} = props;
	const videoRef = useRef<HTMLVideoElement>(null);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	// The shared Modal leaves Escape to a body that hides its close button.
	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === 'Escape') onCloseRef.current?.();
		}
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	}, []);

	useEffect(() => {
		const video = videoRef.current;
		if (!video) return undefined;
		video.muted = !sound;
		if (startAt) video.currentTime = startAt;
		// Refused: the player's own play button is on screen.
		video.play().catch(() => undefined);
		const stopWatching = onVisibilityChange((visible) => {
			if (!visible) video.pause();
		});
		return () => {
			stopWatching();
			video.pause();
			video.removeAttribute('src');
			video.load();
		};
	}, []);

	return (
		<div className={b()} onClick={(e) => e.target === e.currentTarget && onClose?.()}>
			{videoUrl ? (
				<video
					ref={videoRef}
					src={videoUrl}
					controls
					controlsList="nofullscreen noremoteplayback"
					loop
					playsInline
					disablePictureInPicture
				/>
			) : (
				<img src={imageUrl} alt="" />
			)}
			<CloseButton className={b('close')} onClick={onClose} />
		</div>
	);
}
