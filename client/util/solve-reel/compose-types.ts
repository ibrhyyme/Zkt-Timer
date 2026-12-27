export interface ComposeParams {
	/** The camera's recording; null for a video that is drawn whole (the cube video). */
	blob: Blob | null;
	/** Part of the recording kept, in seconds of the file; without one, the span drawn, on the caller's own clock. */
	trimStart: number;
	trimEnd: number;
	/** Seconds drawn by drawEnd after the footage. */
	endSec: number;
	/**
	 * The closing sound, starting `soundSec` into the end, scaled by `soundGain`; mixed only where
	 * the device can encode audio, and left out when it cannot be read.
	 */
	soundUrl: string | null;
	soundSec: number;
	soundGain: number;
	/** Turn clicks to add (turn_sound.ts), on the clock of trimStart; mixed under the same condition. */
	clicks?: number[];
	width: number;
	height: number;
	bitrate: number;
	/** Draws the whole frame, `video` placed where it goes (null without a recording); `fileSec` runs from trimStart to trimEnd. */
	drawFrame: (g: CanvasRenderingContext2D, video: CanvasImageSource | null, fileSec: number) => void;
	/** The closing clip, played from `outroSec` into the end; null when there is none. */
	outroUrl: string | null;
	outroSec: number;
	/**
	 * Draws a frame after the footage, `sec` into the end, with the last frame of the footage and,
	 * from outroSec on, the closing clip's frame (null before it or when it cannot be read).
	 */
	drawEnd: (g: CanvasRenderingContext2D, video: CanvasImageSource | null, sec: number, outro: CanvasImageSource | null) => void;
	onProgress?: (progress: number) => void;
	/** Awaited before each frame: the work stands still while the returned promise is pending. */
	hold?: () => Promise<void> | null;
	/** Stops the work; compose() then rejects. */
	signal?: AbortSignal;
}

export interface SolveReelComposer {
	compose(p: ComposeParams): Promise<Blob>;
}
