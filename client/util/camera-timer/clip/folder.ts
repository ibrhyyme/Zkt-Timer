/**
 * The folder the solve clips go to. A folder handle can only be kept in IndexedDB; the switch
 * itself is a localStorage flag, so with clips off nothing is opened at all.
 */

const FLAG = 'zkt_camera_timer_clips';
const DB = 'zkt-camera-clips';
const STORE = 'folder';
const KEY = 'current';

export function clipsOn(): boolean {
	try {
		return window.localStorage.getItem(FLAG) === '1';
	} catch (e) {
		return false;
	}
}

export function setClipsOn(on: boolean): void {
	try {
		if (on) window.localStorage.setItem(FLAG, '1');
		else window.localStorage.removeItem(FLAG);
	} catch (e) {
		// remembered for this page only
	}
}

function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		const open = window.indexedDB.open(DB, 1);
		open.onupgradeneeded = () => open.result.createObjectStore(STORE);
		open.onerror = () => reject(open.error);
		open.onsuccess = () => {
			const db = open.result;
			const tx = db.transaction(STORE, mode);
			const req = run(tx.objectStore(STORE));
			tx.oncomplete = () => {
				db.close();
				resolve(req.result);
			};
			tx.onerror = tx.onabort = () => {
				db.close();
				reject(tx.error);
			};
		};
	});
}

export async function loadFolder(): Promise<FileSystemDirectoryHandle | null> {
	try {
		return (await withStore('readonly', (s) => s.get(KEY))) || null;
	} catch (e) {
		return null;
	}
}

/** Asks for a folder; null when the user closes the dialog. The choice is remembered. */
export async function pickFolder(): Promise<FileSystemDirectoryHandle | null> {
	let dir: FileSystemDirectoryHandle;
	try {
		dir = await (window as any).showDirectoryPicker({ id: 'zkt-camera-clips', mode: 'readwrite', startIn: 'videos' });
	} catch (e) {
		return null;
	}
	await withStore('readwrite', (s) => s.put(dir, KEY)).catch(() => {});
	return dir;
}

export type FolderState = 'ok' | 'permission' | 'missing';

/** Whether the folder can be written to now. `ask` may show the browser's prompts (needs a click). */
export async function folderState(dir: FileSystemDirectoryHandle, ask: boolean): Promise<FolderState> {
	const handle = dir as any;
	let permission = await handle.queryPermission({ mode: 'readwrite' });
	if (permission !== 'granted' && ask) {
		try {
			// One after the other: asked for both at once, the browser may grant reading alone.
			await handle.requestPermission({ mode: 'read' });
			permission = await handle.requestPermission({ mode: 'readwrite' });
		} catch (e) {
			// The click was too long ago to ask again; the next one goes on from here.
		}
	}
	if (permission !== 'granted') return 'permission';
	try {
		await handle.keys().next();
		return 'ok';
	} catch (e: any) {
		return e?.name === 'NotFoundError' ? 'missing' : 'permission';
	}
}
