// The device id tags every solve (server/util/device_scope.ts). A Basic restore brings a device
// only its own solves plus the untagged ones, so an id that changed without reason would make a
// phone look new and hide its own history until the user moves it back.

import fs from 'fs';
import path from 'path';

let native = false;
const prefs = new Map<string, string>();

jest.mock('@capacitor/core', () => ({
	Capacitor: { isPluginAvailable: () => native, isNativePlatform: () => native, getPlatform: () => 'web' },
	registerPlugin: () => null,
}));
jest.mock('../platform', () => ({ isNative: () => native }));
jest.mock(
	'@capacitor/preferences',
	() => ({
		Preferences: {
			get: async ({ key }: { key: string }) => ({ value: prefs.has(key) ? prefs.get(key) : null }),
			set: async ({ key, value }: { key: string; value: string }) => {
				prefs.set(key, value);
			},
		},
	}),
	{ virtual: true }
);

function installLocalStorage() {
	const store = new Map<string, string>();
	(global as any).localStorage = {
		getItem: (k: string) => (store.has(k) ? store.get(k) : null),
		setItem: (k: string, v: string) => store.set(k, String(v)),
		removeItem: (k: string) => store.delete(k),
	};
	return store;
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { getDeviceId, initDeviceId, resetDeviceIdCacheForTests } = require('../device-id');

describe('device id', () => {
	beforeEach(() => {
		native = false;
		prefs.clear();
		installLocalStorage();
		resetDeviceIdCacheForTests();
	});

	it('is created once and stays the same', () => {
		const first = getDeviceId();
		expect(first).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
		resetDeviceIdCacheForTests();
		expect(getDeviceId()).toBe(first);
		expect(localStorage.getItem('zkt_device_id')).toBe(first);
	});

	it('web: boot keeps the stored id', async () => {
		localStorage.setItem('zkt_device_id', 'web-device-1234');
		expect(await initDeviceId()).toBe('web-device-1234');
	});

	it('native: the Preferences copy wins over a cleared or different localStorage', async () => {
		native = true;
		prefs.set('zkt_device_id', 'phone-device-1234');
		localStorage.setItem('zkt_device_id', 'something-else-99');
		expect(await initDeviceId()).toBe('phone-device-1234');
		expect(getDeviceId()).toBe('phone-device-1234');
		expect(localStorage.getItem('zkt_device_id')).toBe('phone-device-1234');
	});

	it('native: an id only in localStorage is copied into Preferences', async () => {
		native = true;
		localStorage.setItem('zkt_device_id', 'older-app-device-1');
		expect(await initDeviceId()).toBe('older-app-device-1');
		expect(prefs.get('zkt_device_id')).toBe('older-app-device-1');
	});

	it('survives sign-out: nothing that clears account data touches it', () => {
		// Logout and account deletion wipe the account's local data; the device id belongs to
		// the device. A blanket localStorage.clear() anywhere would take it too.
		const files = [
			'../auth/logout.ts',
			'../auth/clear-account-cache.ts',
			'../../components/account/danger_zone/DangerZone.tsx',
		].map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8'));
		for (const src of files) {
			expect(src).not.toContain('zkt_device_id');
			expect(src).not.toMatch(/localStorage\.clear\(/);
			expect(src).not.toMatch(/Preferences\.clear\(/);
		}
	});
});
