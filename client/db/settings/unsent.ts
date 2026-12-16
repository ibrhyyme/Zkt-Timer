import {getLocalStorage, setLocalStorageObject} from '../../util/data/local_storage';

/**
 * Settings changed while the server could not be reached, per account. The value itself is
 * already in this device's `settings` storage; this only remembers which ones the server has
 * not seen. Without it the next launch took the server's older value for a change made on
 * another device and quietly put the setting back.
 */
const UNSENT_KEY = 'settings_unsent';

function readAll(): Record<string, string[]> {
	const stored = getLocalStorage(UNSENT_KEY);
	return stored && typeof stored === 'object' ? stored : {};
}

export function getUnsentSettings(userId: string): string[] {
	const keys = readAll()[userId];
	return Array.isArray(keys) ? keys : [];
}

function write(userId: string, keys: string[]) {
	const all = readAll();
	if (keys.length) all[userId] = keys;
	else delete all[userId];
	setLocalStorageObject(UNSENT_KEY, all);
}

export function markSettingsUnsent(userId: string, keys: string[]) {
	write(userId, Array.from(new Set([...getUnsentSettings(userId), ...keys])));
}

export function markSettingsSent(userId: string, keys: string[]) {
	const unsent = getUnsentSettings(userId);
	if (!unsent.length) return;
	write(userId, unsent.filter((key) => !keys.includes(key)));
}
