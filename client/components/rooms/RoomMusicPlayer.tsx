import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { gql, useLazyQuery } from '@apollo/client';
import { useTranslation } from 'react-i18next';
import { youtubeThumbnail } from '../../util/message-links';
import { serverPath } from '../../util/api-base';
import { X, MagnifyingGlass, Play, Pause, Stop, SkipBack, SkipForward } from 'phosphor-react';

const YOUTUBE_SEARCH = gql`
	query YoutubeSearch($input: YouTubeSearchInput!) {
		youtubeSearch(input: $input) {
			videoId
			title
			channelTitle
			thumbnail
		}
	}
`;

interface YouTubeVideoResult {
	videoId: string;
	title: string;
	channelTitle: string;
	thumbnail: string;
}

interface RoomMusicPlayerProps {
	isOpen: boolean;
	onClose: () => void;
}

function formatTime(seconds: number): string {
	const m = Math.floor(seconds / 60);
	const s = Math.floor(seconds % 60);
	return `${m}:${s.toString().padStart(2, '0')}`;
}

function decodeHtmlEntities(text: string): string {
	const textarea = document.createElement('textarea');
	textarea.innerHTML = text;
	return textarea.value;
}

export default function RoomMusicPlayer({ isOpen, onClose }: RoomMusicPlayerProps) {
	const { t } = useTranslation();

	const [searchQuery, setSearchQuery] = useState('');
	const [currentVideo, setCurrentVideo] = useState<{ videoId: string; title: string } | null>(null);
	const [isPlaying, setIsPlaying] = useState(false);
	const [playlist, setPlaylist] = useState<YouTubeVideoResult[]>([]);
	const [playlistIndex, setPlaylistIndex] = useState(-1);
	const [currentTime, setCurrentTime] = useState(0);
	const [duration, setDuration] = useState(0);
	const seekIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

	/** YouTube's player, once it is ready: until then the object is there but has no methods. */
	const playerRef = useRef<any>(null);
	const creatingRef = useRef(false);
	/** The song picked last; null after stop. The player starts with it when it becomes ready. */
	const wantedRef = useRef<string | null>(null);
	const playerContainerRef = useRef<HTMLDivElement>(null);
	const apiLoadedRef = useRef(false);

	const [searchYoutube, { data, loading, error }] = useLazyQuery<{ youtubeSearch: YouTubeVideoResult[] }>(YOUTUBE_SEARCH, {
		fetchPolicy: 'no-cache',
	});

	const searchResults = data?.youtubeSearch || [];
	const hasSearched = !!data || !!error;

	// Create or change player video
	useEffect(() => {
		wantedRef.current = currentVideo?.videoId ?? null;
		if (!currentVideo || !playerContainerRef.current) return;

		// The YouTube IFrame API is fetched only once the visitor picks a song. This
		// component is mounted in every room, and loading the script on mount sent
		// everyone who merely opened a room to youtube.com. The script itself has to come
		// from www.youtube.com (youtube-nocookie.com answers 404 for it); the `host` below
		// is what moves the player iframe to the privacy-enhanced domain.
		if (!apiLoadedRef.current) {
			apiLoadedRef.current = true;
			if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
				const tag = document.createElement('script');
				tag.src = 'https://www.youtube.com/iframe_api';
				document.head.appendChild(tag);
			}
		}

		const initPlayer = () => {
			if (!window.YT?.Player) return;

			if (playerRef.current) {
				playerRef.current.loadVideoById({ videoId: currentVideo.videoId, suggestedQuality: 'tiny' });
				return;
			}
			if (creatingRef.current) return;
			creatingRef.current = true;

			new window.YT.Player(playerContainerRef.current, {
				host: 'https://www.youtube-nocookie.com',
				height: '1',
				width: '1',
				videoId: currentVideo.videoId,
				playerVars: {
					autoplay: 1,
					controls: 0,
					disablekb: 1,
					fs: 0,
					modestbranding: 1,
					rel: 0,
				},
				events: {
					onReady: (event: any) => {
						playerRef.current = event.target;
						// Force video quality to lowest — saves bandwidth
						// Audio quality is independent from video quality, unaffected
						event.target.setPlaybackQuality('tiny');
						// Stopped, or another song picked, while the player was still loading
						if (!wantedRef.current) {
							event.target.stopVideo();
							return;
						}
						if (wantedRef.current === currentVideo.videoId) {
							event.target.playVideo();
						} else {
							event.target.loadVideoById({ videoId: wantedRef.current, suggestedQuality: 'tiny' });
						}
						setIsPlaying(true);
					},
					onStateChange: (event: any) => {
						if (event.data === 1) {
							setIsPlaying(true);
						} else if (event.data === 2) {
							setIsPlaying(false);
						} else if (event.data === 0) {
							// Video ended — play next song if available
							handleNextRef.current();
						}
					},
				},
			});
		};

		if (window.YT?.Player) {
			initPlayer();
		} else {
			const prev = window.onYouTubeIframeAPIReady;
			window.onYouTubeIframeAPIReady = () => {
				if (prev) prev();
				initPlayer();
			};
		}
	}, [currentVideo?.videoId]);

	// Track player time (every 500ms)
	useEffect(() => {
		if (isPlaying && playerRef.current?.getCurrentTime) {
			seekIntervalRef.current = setInterval(() => {
				setCurrentTime(playerRef.current.getCurrentTime() || 0);
				setDuration(playerRef.current.getDuration?.() || 0);
			}, 500);
		} else if (seekIntervalRef.current) {
			clearInterval(seekIntervalRef.current);
			seekIntervalRef.current = null;
		}
		return () => {
			if (seekIntervalRef.current) {
				clearInterval(seekIntervalRef.current);
			}
		};
	}, [isPlaying]);

	// Search — triggered only by Enter or button
	const handleSearch = useCallback(() => {
		if (searchQuery.trim().length >= 2) {
			searchYoutube({ variables: { input: { query: searchQuery.trim() } } });
		}
	}, [searchQuery, searchYoutube]);

	const handleSelectVideo = (video: YouTubeVideoResult, index?: number) => {
		const videoData = { videoId: video.videoId, title: video.title };
		setCurrentVideo(videoData);
		setSearchQuery('');

		// Save search results as playlist
		if (searchResults.length > 0) {
			setPlaylist(searchResults);
			setPlaylistIndex(index !== undefined ? index : searchResults.findIndex(v => v.videoId === video.videoId));
		}
	};

	const handlePlayPause = () => {
		if (!playerRef.current) return;

		if (isPlaying) {
			playerRef.current.pauseVideo();
		} else {
			playerRef.current.playVideo();
		}
	};

	const handleStop = () => {
		if (playerRef.current) {
			playerRef.current.stopVideo();
		}
		setIsPlaying(false);
		setCurrentVideo(null);
		setPlaylist([]);
		setPlaylistIndex(-1);
	};

	const handleSeek = (value: number) => {
		if (!playerRef.current?.seekTo) return;
		playerRef.current.seekTo(value, true);
		setCurrentTime(value);
	};

	const handlePrev = () => {
		if (playlist.length === 0 || playlistIndex <= 0) return;
		const prevIndex = playlistIndex - 1;
		const prevVideo = playlist[prevIndex];
		setPlaylistIndex(prevIndex);
		setCurrentVideo({ videoId: prevVideo.videoId, title: prevVideo.title });
	};

	const handleNext = () => {
		if (playlist.length === 0 || playlistIndex >= playlist.length - 1) {
			// Playlist finished — restart from beginning
			if (playlist.length > 0) {
				const first = playlist[0];
				setPlaylistIndex(0);
				setCurrentVideo({ videoId: first.videoId, title: first.title });
			}
			return;
		}
		const nextIndex = playlistIndex + 1;
		const nextVideo = playlist[nextIndex];
		setPlaylistIndex(nextIndex);
		setCurrentVideo({ videoId: nextVideo.videoId, title: nextVideo.title });
	};

	// The player keeps the handlers it was created with, so it reads the current one from here.
	const handleNextRef = useRef(handleNext);
	handleNextRef.current = handleNext;

	const hasPrev = playlist.length > 0 && playlistIndex > 0;
	const hasNext = playlist.length > 0;

	const panelContent = (
		<div
			className={`fixed z-[110] transition-all duration-300 ${
				isOpen
					? 'opacity-100 translate-y-0 pointer-events-auto'
					: 'opacity-0 translate-y-4 pointer-events-none'
			} bottom-0 left-0 w-full md:bottom-4 md:right-4 md:left-auto md:w-80`}
		>
			<div className="zt-room-float zt-room-float--dock overflow-hidden">
				{/* Header */}
				<div className="flex items-center justify-between px-3 py-2 border-solid border-b border-text/[0.09]">
					<span className="text-sm font-semibold text-text">{t('rooms.music_player')}</span>
					<button
						onClick={onClose}
						className="p-1 text-text hover:text-text transition-colors"
					>
						<X size={16} weight="bold" />
					</button>
				</div>

				{/* Search */}
				<div className="px-3 py-2">
					<div className="relative flex gap-1.5">
						<div className="relative flex-1">
							<MagnifyingGlass
								size={14}
								className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text"
							/>
							<input
								type="text"
								value={searchQuery}
								onChange={(e) => setSearchQuery(e.target.value)}
								onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
								placeholder={t('rooms.music_search_placeholder')}
								className="w-full bg-text/[0.035] border border-solid border-text/[0.14] rounded pl-8 pr-3 py-1.5 text-sm text-text placeholder-text/[0.72] focus:outline-none focus:border-primary"
							/>
						</div>
						<button
							onClick={handleSearch}
							disabled={searchQuery.trim().length < 2 || loading}
							className="px-2.5 bg-primary hover:bg-primary/[0.88] disabled:bg-text/[0.08] disabled:text-text/[0.72] text-tmo-primary text-xs font-medium rounded transition-colors shrink-0"
						>
							<MagnifyingGlass size={14} weight="bold" />
						</button>
					</div>
				</div>

				{/* Results list */}
				{(searchResults.length > 0 || loading || hasSearched) && (
					<div className="max-h-[200px] overflow-y-auto border-solid border-t border-text/[0.09]">
						{loading ? (
							<div className="px-3 py-4 text-center text-text text-xs">
								{t('rooms.music_searching') || 'Searching...'}
							</div>
						) : error ? (
							<div className="px-3 py-4 text-center text-error text-xs">
								{error.message}
							</div>
						) : searchResults.length > 0 ? (
							searchResults.map((video, idx) => (
								<button
									key={video.videoId}
									onClick={() => handleSelectVideo(video, idx)}
									className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-text/5 transition-colors text-left"
								>
									<img
										src={serverPath(youtubeThumbnail(video.videoId))}
										alt=""
										className="w-10 h-10 rounded object-cover shrink-0 bg-text/[0.08]"
									/>
									<div className="min-w-0 flex-1">
										<div className="text-xs text-text truncate" title={decodeHtmlEntities(video.title)}>{decodeHtmlEntities(video.title)}</div>
										<div className="text-[10px] text-text truncate">{video.channelTitle}</div>
									</div>
								</button>
							))
						) : searchQuery.trim().length >= 2 ? (
							<div className="px-3 py-4 text-center text-text text-xs">
								{t('rooms.music_no_results')}
							</div>
						) : null}
					</div>
				)}

				{/* Now Playing */}
				{currentVideo && (
					<div className="px-3 py-2.5 border-solid border-t border-text/[0.09]">
						<div className="text-[10px] text-text mb-1">{t('rooms.music_now_playing')}</div>
						<div className="text-xs text-text truncate mb-2" title={decodeHtmlEntities(currentVideo.title)}>{decodeHtmlEntities(currentVideo.title)}</div>

						{/* Seek slider */}
						{duration > 0 && (
							<div className="flex items-center gap-1.5 mb-2">
								<span className="text-[10px] text-text w-8 text-right shrink-0">{formatTime(currentTime)}</span>
								<input
									type="range"
									min={0}
									max={Math.floor(duration)}
									value={Math.floor(currentTime)}
									onChange={(e) => handleSeek(Number(e.target.value))}
									className="flex-1 h-1 accent-primary cursor-pointer"
								/>
								<span className="text-[10px] text-text w-8 shrink-0">{formatTime(duration)}</span>
							</div>
						)}

						{/* Controls */}
						<div className="flex items-center justify-center gap-1.5">
							<button
								onClick={handlePrev}
								className={`p-1.5 rounded transition-colors ${hasPrev ? 'bg-text/[0.08] hover:bg-text/[0.12] text-text' : 'bg-text/[0.035] text-text/[0.72] cursor-default'}`}
								disabled={!hasPrev}
							>
								<SkipBack size={14} weight="fill" />
							</button>
							<button
								onClick={handlePlayPause}
								className="p-2 rounded bg-text/[0.12] hover:bg-text/[0.16] transition-colors text-text"
							>
								{isPlaying ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}
							</button>
							<button
								onClick={handleNext}
								className={`p-1.5 rounded transition-colors ${hasNext ? 'bg-text/[0.08] hover:bg-text/[0.12] text-text' : 'bg-text/[0.035] text-text/[0.72] cursor-default'}`}
								disabled={!hasNext}
							>
								<SkipForward size={14} weight="fill" />
							</button>
							<button
								onClick={handleStop}
								className="p-1.5 rounded bg-text/[0.08] hover:bg-text/[0.12] transition-colors text-error ml-1"
							>
								<Stop size={14} weight="fill" />
							</button>
						</div>
					</div>
				)}
			</div>

			{/* Hidden YouTube iframe container */}
			<div
				ref={playerContainerRef}
				style={{ width: 0, height: 0, overflow: 'hidden', position: 'absolute', pointerEvents: 'none' }}
			/>
		</div>
	);

	return createPortal(panelContent, document.body);
}
