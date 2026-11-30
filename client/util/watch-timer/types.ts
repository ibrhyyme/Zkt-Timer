/** Wire format of the WatchTimer plugin (mirrors TimerLink.swift in the private watch repo). */

export interface WatchLinkStatus {
	supported: boolean;
	paired?: boolean;
	/** ZKT Timer is installed on the paired watch. */
	installed?: boolean;
	/** The watch app is in front (or running its session) and takes messages now. */
	reachable?: boolean;
	/** The watch is linked over Bluetooth, the path that keeps working with its screen dimmed. */
	ble?: boolean;
}

/** The watch detector's state (Detector.swift DetectorState). */
export type WatchDetectorState = 'waitingScramble' | 'armed' | 'ready' | 'running';

export interface WatchStateEvent {
	s: WatchDetectorState;
}

export interface WatchStartEvent {
	/** How long ago, on the watch, the solve started (lift backdated to the last still moment). */
	ageMs: number;
}

export interface WatchSessionEvent {
	on: boolean;
	/** Who started the watch session. The phone only stops a session it started. */
	by: 'phone' | 'watch';
	s?: WatchDetectorState;
}

export interface WatchSolve {
	/** "<watch session>-<index>", unique per solve. */
	id: string;
	/** The time, bias already taken off on the watch. */
	ms: number;
	/** Epoch ms of the start, on the watch's clock. */
	at: number;
}
