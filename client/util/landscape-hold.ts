import {Capacitor, registerPlugin} from '@capacitor/core';
import {isNative} from './platform';

/**
 * Streamer Mode in the app: lays the phone's window on its side, so a TV mirroring it shows a wide
 * picture (LandscapeHoldPlugin on both platforms). A binary without the plugin stays upright and
 * the page is drawn turned in CSS instead (useStreamerSide), as does an iPhone on iOS 15: nothing
 * here waits for an answer.
 */
interface LandscapeHoldPlugin {
	hold(options: {on: boolean}): Promise<void>;
}

// Behind the platform guard: at module scope it would otherwise run in Node on SSR.
const LandscapeHold = isNative() ? registerPlugin<LandscapeHoldPlugin>('LandscapeHold') : null;

export function holdLandscape(on: boolean): void {
	if (!LandscapeHold) return;
	// iOS does not report app-target plugins reliably; there an old binary rejects the call.
	if (Capacitor.getPlatform() === 'android' && !Capacitor.isPluginAvailable('LandscapeHold')) return;
	LandscapeHold.hold({on}).catch(() => {});
}
