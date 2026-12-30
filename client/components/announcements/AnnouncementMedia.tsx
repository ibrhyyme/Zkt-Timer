import React, {RefObject, useEffect, useRef, useState} from 'react';
import {Play, SpeakerHigh, SpeakerSlash} from 'phosphor-react';
import {useDispatch} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {openModal} from '../../actions/general';
import {onVisibilityChange} from '../../util/app-visibility';
import {useGeneral} from '../../util/hooks/useGeneral';
import block from '../../styles/bem';
import AnnouncementMediaViewer from './AnnouncementMediaViewer';
import './AnnouncementMedia.scss';

const b = block('announcement-media');

interface Props {
	/** Names the full screen view for a screen reader. */
	title: string;
	imageUrl?: string;
	videoUrl?: string;
}

/**
 * The picture or video above the text, whole at any shape; a press opens it full screen. A file
 * that does not load leaves no empty box: a video falls back to its cover picture, a picture to
 * no media at all.
 */
export default function AnnouncementMedia(props: Props) {
	const {title, imageUrl, videoUrl} = props;
	const {t} = useTranslation();
	const dispatch = useDispatch();
	const videoRef = useRef<HTMLVideoElement>(null);
	const [videoFailed, setVideoFailed] = useState(false);
	const [imageFailed, setImageFailed] = useState(false);
	const [loaded, setLoaded] = useState(false);
	const [sound, setSound] = useState(false);

	const showVideo = !!videoUrl && !videoFailed;
	const {stopped, start} = useSilentLoop(videoRef, showVideo);

	useEffect(() => {
		if (videoRef.current) videoRef.current.muted = !sound;
	}, [sound]);

	if (!showVideo && (!imageUrl || imageFailed)) return null;

	function openViewer() {
		dispatch(
			openModal(
				<AnnouncementMediaViewer
					imageUrl={showVideo ? undefined : imageUrl}
					videoUrl={showVideo ? videoUrl : undefined}
					startAt={videoRef.current?.currentTime}
					sound={sound}
				/>,
				{label: title, fullSize: true, noPadding: true, hideCloseButton: true}
			)
		);
	}

	return (
		<div className={b({loaded})}>
			<button type="button" className={b('open')} onClick={openViewer} aria-label={t('announcement_modal.open_full')}>
				{showVideo ? (
					<video
						ref={videoRef}
						src={videoUrl}
						poster={imageUrl || undefined}
						muted
						loop
						playsInline
						disablePictureInPicture
						preload="metadata"
						onLoadedMetadata={() => setLoaded(true)}
						onError={() => setVideoFailed(true)}
					/>
				) : (
					<img src={imageUrl} alt="" onLoad={() => setLoaded(true)} onError={() => setImageFailed(true)} />
				)}
			</button>
			{showVideo && stopped && (
				<button type="button" className={b('play')} onClick={start} aria-label={t('pro_page.video_play')}>
					<Play weight="fill" />
				</button>
			)}
			{showVideo && loaded && (
				<button
					type="button"
					className={b('sound')}
					onClick={() => setSound(!sound)}
					aria-label={t(sound ? 'announcement_modal.sound_off' : 'announcement_modal.sound_on')}
				>
					{sound ? <SpeakerHigh weight="fill" /> : <SpeakerSlash weight="fill" />}
				</button>
			)}
		</div>
	);
}

/**
 * Plays the video only while it is looked at: not in a hidden tab or app, not scrolled away, not
 * under another window (its own full screen view included). `stopped` means it waits for a press,
 * under reduced motion or when the browser refused to start it. On the way out the file is let go.
 */
function useSilentLoop(ref: RefObject<HTMLVideoElement>, enabled: boolean) {
	const openModals = useGeneral('modals').length;
	const [ownDepth] = useState(openModals);
	const [visible, setVisible] = useState(true);
	const [onScreen, setOnScreen] = useState(false);
	const [stopped, setStopped] = useState(false);

	useEffect(() => onVisibilityChange(setVisible), []);

	useEffect(() => {
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setStopped(true);
	}, []);

	useEffect(() => {
		const video = ref.current;
		if (!video) return undefined;
		const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), {threshold: 0.2});
		observer.observe(video);
		return () => {
			observer.disconnect();
			video.pause();
			video.removeAttribute('src');
			video.load();
		};
	}, [enabled]);

	const playing = enabled && visible && onScreen && !stopped && openModals <= ownDepth;

	useEffect(() => {
		const video = ref.current;
		if (!video) return;
		if (!playing) {
			video.pause();
			return;
		}
		video.play().catch((error) => {
			// AbortError is our own pause landing before the start.
			if (error?.name === 'NotAllowedError') setStopped(true);
		});
	}, [playing]);

	return {stopped, start: () => setStopped(false)};
}
