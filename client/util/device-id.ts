import { Capacitor } from '@capacitor/core';
import { isNative } from './platform';
import { generateUUID } from '../../shared/code';

// Which device a solve was made on (Solve.device_id). A Basic restore brings a device only its
// own solves plus the untagged ones (server/util/device_scope.ts); every device sees everything
// with Pro.
//
// Per device, not per account: logout and account deletion leave it alone
// (util/auth/clear-account-cache.ts). A new id makes this device look new, so its own earlier
// solves would need moving back ("Buraya taşı").
//
// Storage: on native, @capacitor/preferences is the durable copy (the WebView's localStorage can
// be cleared under the app); localStorage is the synchronous mirror that solve saves read. On the
// web there is only localStorage. Safari's 7-day storage rule can wipe it: the device then counts
// as new, which the other-devices card is there for.
const DEVICE_ID_KEY = 'zkt_device_id';

let cachedId: string | null = null;

function readLocal(): string | null {
	try {
		return localStorage.getItem(DEVICE_ID_KEY) || null;
	} catch {
		return null;
	}
}

function writeLocal(id: string): void {
	try {
		localStorage.setItem(DEVICE_ID_KEY, id);
	} catch {
		// Storage refused: the id lives in memory for this run.
	}
}

function preferencesAvailable(): boolean {
	return isNative() && Capacitor.isPluginAvailable('Preferences');
}

async function writePreferences(id: string): Promise<void> {
	try {
		const { Preferences } = await import('@capacitor/preferences');
		await Preferences.set({ key: DEVICE_ID_KEY, value: id });
	} catch (e) {
		console.error('[device-id] Preferences write failed:', (e as any)?.message);
	}
}

/**
 * Settles the id before anything is saved: on native the Preferences copy wins over
 * localStorage, so a cleared WebView storage does not turn the phone into a new device.
 * Called at the start of every boot (layout/init.ts). Never throws.
 */
export async function initDeviceId(): Promise<string> {
	if (preferencesAvailable()) {
		try {
			const { Preferences } = await import('@capacitor/preferences');
			const { value } = await Preferences.get({ key: DEVICE_ID_KEY });
			if (value) {
				cachedId = value;
				if (readLocal() !== value) writeLocal(value);
				return value;
			}
		} catch (e) {
			console.error('[device-id] Preferences read failed:', (e as any)?.message);
		}
		const id = getDeviceId();
		await writePreferences(id);
		return id;
	}
	return getDeviceId();
}

/** This device's id, created on first use. Synchronous, for the save paths. */
export function getDeviceId(): string {
	if (cachedId) return cachedId;
	const stored = readLocal();
	if (stored) {
		cachedId = stored;
		return stored;
	}
	const id = generateUUID();
	cachedId = id;
	writeLocal(id);
	if (preferencesAvailable()) void writePreferences(id);
	return id;
}

/** Test hook: forget the in-memory copy. */
export function resetDeviceIdCacheForTests(): void {
	cachedId = null;
}
