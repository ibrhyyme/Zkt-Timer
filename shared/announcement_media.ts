// The one media slot of an announcement. imageUrl alone is a picture; with a videoUrl beside it,
// the picture is the video's cover and what app versions without the video field show.

/** Same ceiling as the timer's video background; the upload route is sized for it. */
export const MAX_ANNOUNCEMENT_VIDEO_MB = 40;

/**
 * An address the player can open: an MP4 file, the one format every phone plays. The page of a
 * video site is not a file. Plain http only from the local dev server, browsers block it elsewhere.
 */
export function isPlayableVideoUrl(value: string): boolean {
	try {
		const url = new URL(value);
		return (url.protocol === 'https:' || url.hostname === 'localhost') && /\.mp4$/i.test(url.pathname);
	} catch {
		return false;
	}
}
