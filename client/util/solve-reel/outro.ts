/**
 * The closing seconds of every solve video: the same branded scene each time. A pre-rendered clip
 * (public/videos/zkt-outro.mp4, made in Blender) spins the 3D ZKT logo into place on the brand
 * ground with the name under it from the start (2026-12-22: the name and the logo come
 * together). The closing sound (public/videos/zkt-outro.mp3) starts with the clip and its last
 * glint falls on the light sweeping across the logo, 1 s in. Pure timing: draw.ts draws the
 * scene, the composer mixes the sound.
 */

export const OUTRO_SEC = 2.5;
export const OUTRO_CLIP_URL = '/public/videos/zkt-outro.mp4';
export const OUTRO_SOUND_URL = '/public/videos/zkt-outro.mp3';
/** Brings the sound file's peak to -3 dBFS, the level of the approved preview. */
export const OUTRO_SOUND_GAIN = 1.18;
/** The share card fades into the clip. */
export const OUTRO_FADE_SEC = 0.35;

function clamp01(t: number) {
	return t < 0 ? 0 : t > 1 ? 1 : t;
}

export interface OutroPose {
	/** Opacity of the clip, and of the name under the logo, over the share card. */
	ground: number;
}

export function outroPose(sec: number): OutroPose {
	return {ground: clamp01(sec / OUTRO_FADE_SEC)};
}
