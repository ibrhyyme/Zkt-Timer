import {useSyncExternalStore} from 'react';

// An admin's look at the ad's places: sample boxes instead of the ad, on this screen only, until
// it is switched off or the page is reloaded. Nothing of Google is loaded for it.
let on = false;
const listeners = new Set<() => void>();

export function setAdPreview(next: boolean): void {
	on = next;
	listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useAdPreview(): boolean {
	return useSyncExternalStore(
		subscribe,
		() => on,
		() => false
	);
}
