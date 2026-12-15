/**
 * The year in review's music: a 62 s ElevenLabs track made for the Beyoğlu tournament film
 * (marimba, ukulele, claps), looped. Loaded only when it is first played, on a press, since a
 * browser plays sound only after a gesture. On by default; the choice is kept on the device.
 */

export const YEAR_MUSIC_URL = '/public/audio/year-review.mp3';
const MUSIC_KEY = 'zt_year_review_music';
const VOLUME = 0.5;

export interface YearMusic {
	play(): void;
	pause(): void;
	dispose(): void;
}

export function isYearMusicOn(): boolean {
	try {
		return localStorage.getItem(MUSIC_KEY) !== 'off';
	} catch {
		return true;
	}
}

export function setYearMusicOn(on: boolean) {
	try {
		localStorage.setItem(MUSIC_KEY, on ? 'on' : 'off');
	} catch {
		// Private mode: the choice lasts this visit.
	}
}

export function createYearMusic(): YearMusic {
	const audio = new Audio(YEAR_MUSIC_URL);
	audio.loop = true;
	audio.volume = VOLUME;
	return {
		play() {
			// Refused without a gesture or when the file cannot load: the story goes on silent.
			audio.play().catch(() => {});
		},
		pause() {
			audio.pause();
		},
		dispose() {
			audio.pause();
			audio.removeAttribute('src');
			audio.load();
		},
	};
}
