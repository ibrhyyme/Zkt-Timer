import type { BrainResult } from '../engine';
import type { WireDecoderConfig } from '../phone/wire';

/**
 * What the solve clips (recorder.ts) need from the camera engine. The engine and the phone
 * receiver hold one ClipTap or null; with clips off it is null and nothing extra runs.
 *
 * No VideoFrame crosses this interface: the clip reads the computer's camera off the track with
 * its own reader and closes those frames itself, and a phone's frames arrive already encoded.
 */
export interface ClipTap {
	/** The computer's camera opened (its stream) or closed (null). */
	localStream(stream: MediaStream | null): void;
	/** The phone's decoder config, in channel order with the frames it belongs to. */
	phoneConfig(config: WireDecoderConfig): void;
	/** One encoded phone frame as it arrived. The bytes are shared: read only. */
	phoneFrame(seq: number, key: boolean, tsUs: number, data: Uint8Array): void;
	/** The phone link was dropped; the next phone numbers its frames from 0 again. */
	phoneReset(): void;
	/** Every brain result, after the engine acted on it: the time never waits for a clip. */
	result(r: BrainResult): void;
}
