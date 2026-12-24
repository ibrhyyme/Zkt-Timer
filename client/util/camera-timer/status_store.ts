import { useEffect, useState } from 'react';
import type { CubeSays } from './cube_check';

/**
 * Discrete Kamera Timer state for the rest of the timer page. Like the magnet's store, the
 * green state lives here, not in canStart: KeyWatcher relies on canStart never being true
 * without a live Space or touch hold.
 */
export interface CameraTimerStatus {
	/** The camera is open and the brain runs (CameraTimer mounted and started). */
	engaged: boolean;
	/** Both hands rest on the pads: lifting one starts (digits green, like a StackMat). */
	green: boolean;
	/**
	 * The camera missed a stop and the solve was ended by hand (decision.ts cameraMissedStop): say
	 * to hold the hands on the table. Shown during the next solves until a camera stop lands.
	 */
	holdHint: boolean;
	/** What the cube check saw (cube_check.ts), until the hands are on the pads again. */
	cubeSays: CubeSays | null;
	/** That scramble keeps the camera from starting (CubeCheck.refused). */
	startRefused: boolean;
}

const INITIAL: CameraTimerStatus = { engaged: false, green: false, holdHint: false, cubeSays: null, startRefused: false };

let status: CameraTimerStatus = INITIAL;
const listeners = new Set<() => void>();

export function getCameraTimerStatus(): CameraTimerStatus {
	return status;
}

export function setCameraTimerStatus(partial: Partial<CameraTimerStatus>): void {
	let changed = false;
	for (const key of Object.keys(partial) as (keyof CameraTimerStatus)[]) {
		if (status[key] !== partial[key]) {
			changed = true;
			break;
		}
	}
	if (!changed) return;
	status = { ...status, ...partial };
	listeners.forEach((listener) => listener());
}

export function resetCameraTimerStatus(): void {
	setCameraTimerStatus(INITIAL);
	pendingStopEpoch = null;
}

export function useCameraTimerStatus(): CameraTimerStatus {
	const [value, setValue] = useState(getCameraTimerStatus);
	useEffect(() => {
		const update = () => setValue(getCameraTimerStatus());
		listeners.add(update);
		update();
		return () => {
			listeners.delete(update);
		};
	}, []);
	return value;
}

// The wall-clock time the running solve will stop at, while the hands sit in the stop pose and
// the brain waits out its confirmation (pad timer pendingStopT). The display freezes there at
// once instead of running on and jumping back when the stop lands.
// A plain variable, read by TimeDisplay's 33 ms tick: it changes on every frame.
let pendingStopEpoch: number | null = null;

export function getCameraPendingStop(): number | null {
	return pendingStopEpoch;
}

export function setCameraPendingStop(epoch: number | null): void {
	pendingStopEpoch = epoch;
}
