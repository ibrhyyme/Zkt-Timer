import type { DeviceProfile } from '../../../util/device-profile';

/**
 * Which timer inputs a device offers, in which order, and what a stored `timer_type`
 * means on this device. One pure module for the desktop dropdown (TimerTypePicker), the
 * mobile grid (TimerTypeGrid), the settings screen and the settings read layer, so the
 * pickers cannot drift apart again (they used to list the inputs in two different orders
 * with two different names).
 *
 * No imports beyond types: `client/db/settings/query.ts` reads `effectiveTimerType` from
 * here, so this file must never import the settings layer back.
 */

/** Stored `timer_type` values. Kept in step with AllSettings['timer_type']. */
export type StoredTimerType = 'keyboard' | 'smart' | 'stackmat' | 'gantimer' | 'qiyitimer' | 'virtual' | 'magnet' | 'camera' | 'watch';

/**
 * What a picker shows. Two choices map onto something that is not a timer_type:
 * `manual` is the manual_entry mode, and `qiyiwired` is the QiYi wired timer, which runs on
 * the StackMat engine (same 1200 Hz signal, same jack, same stored device id). The brand
 * only picks the label and which of the two desktop options is checked.
 */
export type TimerChoice =
	| 'keyboard'
	| 'smart'
	| 'manual'
	| 'magnet'
	| 'virtual'
	| 'gantimer'
	| 'qiyitimer'
	| 'stackmat'
	| 'qiyiwired'
	| 'camera'
	| 'watch';

export type WiredBrand = 'stackmat' | 'qiyi';

/** The mobile grid has 8 cells; the last one is Quick Settings. */
export const GRID_TIMER_CELLS = 7;

/** Wired timers need an audio jack and a desktop browser: never on phones, tablets or the app. */
export function wiredOffered(device: DeviceProfile): boolean {
	return !device.native && !device.touchFirst;
}

/** The magnetometer stream exists only in the app. Whether the binary ships it is the probe's call. */
export function magnetOfferedOnDevice(device: DeviceProfile): boolean {
	return device.native;
}

/**
 * The Watch Timer: an Apple Watch times the solve, so only the app. Whether this is an iPhone
 * whose binary ships the WatchTimer plugin is the probe's call (watch-timer/plugin.ts).
 */
export function watchOfferedOnDevice(device: DeviceProfile): boolean {
	return device.native;
}

/**
 * The Kamera Timer watches the hands through a camera on a desktop browser (the phone is only
 * ever going to be its camera, never its timer). Whether this user gets it (admins while it is
 * tested) and whether the server has the brain is the caller's call (`cameraAvailable`).
 */
export function cameraOfferedOnDevice(device: DeviceProfile): boolean {
	return !device.native && !device.touchFirst;
}

export interface ChoiceListInput {
	device: DeviceProfile;
	/** The MagnetDetector probe succeeded (false while it runs, and on old binaries). */
	magnetAvailable: boolean;
	/** The plugin answered but the phone lacks the sensor: the tile stays, locked with the reason. */
	magnetUnsupported?: boolean;
	/** Allowed for this user and the brain manifest loaded (false while it loads). */
	cameraAvailable?: boolean;
	/** The WatchTimer plugin answered (iPhone app with the watch build; false while it runs). */
	watchAvailable?: boolean;
	/** Friendly rooms run their own timer overlay, which has no magnet path. */
	inRoom: boolean;
	layout: 'dropdown' | 'grid';
}

/**
 * The inputs to offer, in the owner's order (most used first):
 *   dropdown: Keyboard, Smart Cube, Manual Entry, Virtual Cube, GAN Timer, QiYi Timer,
 *             StackMat, QiYi wired   (desktop web)
 *   grid:     Touch, Smart Cube, Manual Entry, Magnet Timer, Virtual Cube, GAN Timer,
 *             QiYi Timer, + Quick Settings   (phones, the app)
 * A tablet in landscape gets the dropdown with the phone's inputs (Magnet in the app, no
 * wired). A narrow desktop window gets the grid; with no Magnet there it fills the free cell
 * with one wired entry so desktop users keep it.
 */
export function timerChoices(input: ChoiceListInput): TimerChoice[] {
	const list: TimerChoice[] = ['keyboard', 'smart', 'manual'];
	if (magnetOfferedOnDevice(input.device) && (input.magnetAvailable || input.magnetUnsupported) && !input.inRoom) {
		list.push('magnet');
	}
	// Only the iPhone app with the plugin, so it never pushes a desktop cell out. A ninth cell
	// takes the full last row (EdgeDrawer.scss :last-child:nth-child(odd)).
	if (watchOfferedOnDevice(input.device) && input.watchAvailable && !input.inRoom) {
		list.push('watch');
	}
	list.push('virtual', 'gantimer', 'qiyitimer');
	if (wiredOffered(input.device)) {
		if (input.layout === 'dropdown') {
			list.push('stackmat', 'qiyiwired');
		} else if (list.length < GRID_TIMER_CELLS) {
			list.push('stackmat');
		}
	}
	// Last, as a test input. The narrow desktop grid is already full with the wired cell.
	if (cameraOfferedOnDevice(input.device) && input.cameraAvailable && !input.inRoom && list.length < (input.layout === 'grid' ? GRID_TIMER_CELLS : Infinity)) {
		list.push('camera');
	}
	return list;
}

/**
 * What a stored `timer_type` means on this device. Read side only: the stored value is
 * never rewritten, so a phone does not overwrite the choice a desktop synced, and mobile web
 * does not overwrite the Magnet Timer the app synced (both share `mobile_prefs`). An input
 * the device cannot run reads as the touch/keyboard timer.
 */
export function effectiveTimerType<T extends string>(stored: T, device: DeviceProfile): T | 'keyboard' {
	if (stored === 'stackmat' && !wiredOffered(device)) return 'keyboard';
	if (stored === 'magnet' && !magnetOfferedOnDevice(device)) return 'keyboard';
	if (stored === 'camera' && !cameraOfferedOnDevice(device)) return 'keyboard';
	if (stored === 'watch' && !watchOfferedOnDevice(device)) return 'keyboard';
	return stored;
}

/** The engine value a choice selects (rooms' allow-lists and Pro gates speak engine values). */
export function choiceEngineType(choice: TimerChoice): StoredTimerType | 'manual' {
	if (choice === 'qiyiwired') return 'stackmat';
	return choice;
}

export interface ActiveChoiceInput {
	/** Already effective (see effectiveTimerType). */
	timerType: string;
	manualEntry: boolean;
	wiredBrand: WiredBrand | null | undefined;
	/** Pro (or admin) and the probe has not failed. */
	magnetUsable: boolean;
	/** Allowed (admin) and the brain manifest has not failed to load. */
	cameraUsable?: boolean;
	/** Pro (or admin) and the WatchTimer probe has not failed. */
	watchUsable?: boolean;
	inRoom: boolean;
	/** The list on screen, so a brand that has no row of its own lands on the row that exists. */
	offered: TimerChoice[];
}

/** Which row or cell is checked. Always one of `offered`. */
export function activeChoice(i: ActiveChoiceInput): TimerChoice {
	let choice: TimerChoice;
	if (i.manualEntry) {
		choice = 'manual';
	} else if (i.timerType === 'stackmat') {
		choice = i.wiredBrand === 'qiyi' ? 'qiyiwired' : 'stackmat';
		if (!i.offered.includes(choice) && i.offered.includes('stackmat')) choice = 'stackmat';
	} else if (i.timerType === 'magnet' && (!i.magnetUsable || i.inRoom)) {
		choice = 'keyboard';
	} else if (i.timerType === 'camera' && (!i.cameraUsable || i.inRoom)) {
		choice = 'keyboard';
	} else if (i.timerType === 'watch' && (!i.watchUsable || i.inRoom)) {
		choice = 'keyboard';
	} else {
		choice = i.timerType as TimerChoice;
	}
	return i.offered.includes(choice) ? choice : 'keyboard';
}

export interface MagnetTimerInput {
	timerType: string;
	manualEntry: boolean;
	/** canUseMagnetStart(me). */
	allowed: boolean;
	/** undefined while the probe runs, null when it failed. */
	caps: unknown | null | undefined;
}

/**
 * The Magnet Timer owns the start and stop (touch neither starts nor stops). A Magnet
 * selection that lost Pro, or whose probe failed, falls back to the touch timer so the page
 * never sits on an input that cannot start. A probe still in flight counts as available,
 * like reversed use, so the first tap after opening the app is not taken as a touch start.
 */
export function magnetTimerOwnsInput(i: MagnetTimerInput): boolean {
	return i.timerType === 'magnet' && !i.manualEntry && i.allowed && i.caps !== null;
}

export interface CameraTimerInput {
	timerType: string;
	manualEntry: boolean;
	/** canUseCameraTimer(me). */
	allowed: boolean;
	/** The brain manifest: undefined while it loads, null when the server has none. */
	manifest: unknown | null | undefined;
}

/**
 * The Kamera Timer owns the start and stop: the hands leaving the pads start, coming back
 * stops, and Space only stops a running solve (the way out when the camera misses a stop).
 * A Kamera selection by someone who may not use it, or on a server without the brain, falls
 * back to the keyboard timer. A manifest still loading counts as available, so a Space press
 * in the first moment after the page opens does not start a keyboard solve.
 */
export function cameraTimerOwnsInput(i: CameraTimerInput): boolean {
	return i.timerType === 'camera' && !i.manualEntry && i.allowed && i.manifest !== null;
}

export interface WatchTimerInput {
	timerType: string;
	manualEntry: boolean;
	/** canUseWatchTimer(me). */
	allowed: boolean;
	/** The WatchTimer probe: undefined while it runs, null without the plugin. */
	link: unknown | null | undefined;
}

/**
 * The Watch Timer owns the start and stop: the watch sees the hand leave the table and hit it
 * again, and the phone neither starts nor stops on touch or Space (it would run a clock the
 * watch knows nothing about). A Watch selection without Pro or without the plugin falls back to
 * the touch timer. A probe still in flight counts as available, so the first tap after opening
 * the app is not taken as a touch start.
 */
export function watchTimerOwnsInput(i: WatchTimerInput): boolean {
	return i.timerType === 'watch' && !i.manualEntry && i.allowed && i.link !== null;
}
