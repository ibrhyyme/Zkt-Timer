/**
 * When the browser blocks site data (Chrome "don't allow sites to save data", some in-app
 * browsers), even reading `window.localStorage` throws a SecurityError. The app reads it in
 * hundreds of places, so the first one in a render took the whole page down. This swaps in an
 * in-memory Storage for that page load instead: the app works and, as the visitor asked,
 * nothing is kept after the tab closes.
 *
 * Imported first in the client entry, before any module that reads storage at load time.
 */

class MemoryStorage implements Storage {
	private items = new Map<string, string>();

	get length() {
		return this.items.size;
	}

	clear() {
		this.items.clear();
	}

	getItem(key: string) {
		return this.items.has(key) ? this.items.get(key) : null;
	}

	key(index: number) {
		return Array.from(this.items.keys())[index] ?? null;
	}

	removeItem(key: string) {
		this.items.delete(key);
	}

	setItem(key: string, value: string) {
		this.items.set(key, String(value));
	}
}

function ensureStorage(name: 'localStorage' | 'sessionStorage') {
	try {
		window[name].getItem('');
	} catch {
		try {
			Object.defineProperty(window, name, {value: new MemoryStorage(), configurable: true});
		} catch {
			// Not replaceable here: the readers' own guards are all that is left.
		}
	}
}

if (typeof window !== 'undefined') {
	ensureStorage('localStorage');
	ensureStorage('sessionStorage');
}

// A module, not a global script: without an export TypeScript puts MemoryStorage in the
// global scope, where it clashed with a test's own MemoryStorage (TS2300).
export {};
