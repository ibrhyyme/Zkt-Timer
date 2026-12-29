import { useEffect, useState } from 'react';
import { getStore } from '../../components/store';
import { toMs } from '../cubes/active_cube';

/**
 * The solves the signed-in member saved, and the few of them shown on the profile. A module store
 * mirrored to localStorage per account, like My Cubes (client/lib/cubes/store.ts), so saving works
 * offline and shows from the first frame. sync.ts sends the presses and reads the server.
 *
 * Only ids live here. A solve that is not on this device (Basic, second device) stays in the list
 * and shows once it arrives.
 */

export interface SavedEntry {
	/** false: removed. Kept for its set_at, so that saving it again on a slow clock is still the newer press. */
	saved: boolean;
	/** When the member pressed, epoch ms. The newer press wins across devices. */
	set_at: number;
	/** 1 to 3: its place on the profile. */
	place: number | null;
	/** Not on the server yet. */
	pending?: true;
}

export type SavedEntries = Record<string, SavedEntry>;

export interface SavedState {
	/** Account the state belongs to. null: nobody signed in (or SSR). */
	userId: string | null;
	entries: SavedEntries;
	/** Ids of the saved solves, newest first. */
	saved: string[];
	/** Ids of the solves on the profile, in their order. */
	profile: string[];
}

export interface SentChange {
	solve_id: string;
	saved: boolean;
	set_at: number;
}

const STORAGE_VERSION = 1;
const STORAGE_PREFIX = 'zkt_saved_solves:';

const EMPTY: SavedState = Object.freeze({ userId: null, entries: {}, saved: [], profile: [] }) as SavedState;

let state: SavedState = EMPTY;
// Goes up with every change made on this device, and again when the server has taken it: a list read
// before that must not undo it.
let version = 0;
// false once a write failed (private mode, full quota): this tab's memory is then the newer copy.
let storageWorks = true;
const listeners = new Set<() => void>();

function build(userId: string, entries: SavedEntries): SavedState {
	const ids = Object.keys(entries).filter((id) => entries[id].saved);
	return {
		userId,
		entries,
		saved: [...ids].sort((a, b) => entries[b].set_at - entries[a].set_at),
		profile: ids.filter((id) => entries[id].place).sort((a, b) => entries[a].place - entries[b].place),
	};
}

function toEntry(raw: any): SavedEntry | null {
	const setAt = toMs(raw?.set_at);
	if (setAt === null) return null;
	return {
		saved: raw.saved !== false,
		set_at: setAt,
		place: raw.place ?? raw.profile_place ?? null,
		...(raw.pending ? { pending: true as const } : {}),
	};
}

function readStored(userId: string): SavedEntries {
	try {
		const raw = window.localStorage.getItem(STORAGE_PREFIX + userId);
		if (!raw) return {};
		const parsed = JSON.parse(raw);
		if (parsed?.v !== STORAGE_VERSION) return {};
		const entries: SavedEntries = {};
		for (const [id, value] of Object.entries(parsed.entries || {})) {
			const entry = toEntry(value);
			if (entry) entries[id] = entry;
		}
		return entries;
	} catch {
		return {};
	}
}

function currentUserId(): string | null {
	try {
		return getStore()?.getState()?.account?.me?.id || null;
	} catch {
		return null;
	}
}

function notify(): void {
	listeners.forEach((listener) => listener());
}

/** State of the signed-in account. Empty on the server and for visitors. */
export function getSavedState(): SavedState {
	if (typeof window === 'undefined') return EMPTY;
	const userId = currentUserId();
	if (userId !== state.userId) state = userId ? build(userId, readStored(userId)) : EMPTY;
	return state;
}

/**
 * Every change starts from what is stored now, not from this tab's memory: another tab may have
 * saved something since, and writing the old list back would drop it.
 */
function change(edit: (entries: SavedEntries) => SavedEntries): void {
	const { userId, entries } = getSavedState();
	if (!userId) return;
	const next = edit(storageWorks ? readStored(userId) : { ...entries });
	try {
		window.localStorage.setItem(STORAGE_PREFIX + userId, JSON.stringify({ v: STORAGE_VERSION, entries: next }));
	} catch {
		storageWorks = false;
	}
	state = build(userId, next);
	notify();
}

function installTabListener(): void {
	window.addEventListener('storage', (event) => {
		if (!state.userId || event.key !== STORAGE_PREFIX + state.userId) return;
		state = build(state.userId, readStored(state.userId));
		notify();
	});
}

let tabListenerInstalled = false;
// Server render has no saved solves and the first client render must match it (hydrate), so a hook
// mounted during hydration starts empty; one mounted after that reads the state at once.
let clientMounted = false;

export function useSavedSolves(): SavedState {
	const [value, setValue] = useState<SavedState>(() => (clientMounted ? getSavedState() : EMPTY));
	useEffect(() => {
		clientMounted = true;
		if (!tabListenerInstalled) {
			tabListenerInstalled = true;
			installTabListener();
		}
		const read = () => setValue(getSavedState());
		read();
		listeners.add(read);
		return () => {
			listeners.delete(read);
		};
	}, []);
	return value;
}

/** The member pressed the button on a solve. Applied at once and marked pending; sync.ts sends it. */
export function setSavedLocal(solveId: string, saved: boolean, at: number = Date.now()): void {
	version += 1;
	change((entries) => {
		const prev = entries[solveId];
		entries[solveId] = {
			saved,
			// Later than the press it replaces, also when the device's clock jumped back.
			set_at: Math.max(at, (prev?.set_at ?? 0) + 1),
			// A solve that is no longer saved leaves the profile too.
			place: saved ? (prev?.place ?? null) : null,
			pending: true,
		};
		return entries;
	});
}

export function localVersion(): number {
	return version;
}

export function markChanged(): void {
	version += 1;
}

/** These solves were deleted on this device: they are neither saved nor on the profile any more. */
export function forgetSolves(ids: string[]): void {
	version += 1;
	const { entries } = getSavedState();
	if (!ids.some((id) => entries[id])) return;
	change((stored) => {
		for (const id of ids) delete stored[id];
		return stored;
	});
}

export function pendingChanges(): SentChange[] {
	const { entries } = getSavedState();
	return Object.keys(entries)
		.filter((id) => entries[id].pending)
		.map((id) => ({ solve_id: id, saved: entries[id].saved, set_at: entries[id].set_at }));
}

/**
 * The member's list from the server (mySavedSolves, setProfileSolves). It replaces the local one,
 * except presses that are not sent yet and are newer. Ignored when the account changed meanwhile.
 */
export function applyServerList(userId: string, rows: ReadonlyArray<any>): void {
	if (getSavedState().userId !== userId) return;
	version += 1;
	change((entries) => {
		const next: SavedEntries = {};
		for (const row of rows) {
			const entry = toEntry(row);
			if (row?.solve_id && entry) next[row.solve_id] = entry;
		}
		for (const [id, entry] of Object.entries(entries)) {
			if (!entry.pending || next[id]?.set_at >= entry.set_at) continue;
			next[id] = { ...entry, place: entry.saved ? (next[id]?.place ?? null) : null };
		}
		return next;
	});
}

/**
 * The server answered saveSolves. A solve pressed again while the request was under way keeps its
 * newer press. The match is on the time sent: the server may have stored an earlier one (it clamps
 * a clock that runs ahead).
 */
export function applySaveAnswer(
	userId: string,
	sent: SentChange[],
	answer: { saved_solves?: any[]; gone?: string[] },
	keepWaiting: (solveId: string) => boolean
): void {
	if (getSavedState().userId !== userId) return;
	const rows = new Map((answer.saved_solves || []).map((row) => [row.solve_id, row]));
	const gone = new Set(answer.gone || []);
	version += 1;
	change((entries) => {
		for (const { solve_id: id, set_at } of sent) {
			if (entries[id]?.set_at !== set_at) continue;
			const row = rows.get(id);
			if (row) entries[id] = toEntry(row);
			// Deleted elsewhere, or never uploaded and no longer on this device.
			else if (gone.has(id) || !keepWaiting(id)) delete entries[id];
		}
		return entries;
	});
}
