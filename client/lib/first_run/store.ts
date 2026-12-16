// Device memory of the first-run hints (first_run.ts), and the signal that asks an edge drawer
// to show its label. localStorage, wrapped: with storage refused the hints last one page load.

import { useSyncExternalStore } from 'react';
import { getSolveDb } from '../../db/solves/init';
import { Band, EdgeSide, FirstRunState, parseFirstRun } from './first_run';

const STORAGE_KEY = 'zt_first_run';

/** Set once a drawer has been opened; its notch is the plain thin one from then on. */
export const DRAWER_USED_KEYS: Record<EdgeSide, string> = {
	right: 'zkt_notch_used',
	left: 'zkt_notch_left_used',
};

let state: FirstRunState | null = null;
const listeners = new Set<() => void>();

function write(next: FirstRunState) {
	state = next;
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
	} catch {
		// Storage refused: kept for this page load only.
	}
	listeners.forEach((listener) => listener());
}

function localSolveCount(): number {
	return getSolveDb()?.count() || 0;
}

/** Called by the phone timer once the solves are loaded: new here means no solve on the device. */
export function initFirstRun() {
	if (state) return;
	let stored: FirstRunState | null = null;
	try {
		stored = parseFirstRun(localStorage.getItem(STORAGE_KEY));
	} catch {}
	write(stored || { newcomer: localSolveCount() === 0, solves: 0, labels: [] });
}

/** A solve of their own was saved on the timer. Returns the state it leaves behind. */
export function noteFirstRunSolve(): FirstRunState | null {
	if (!state?.newcomer) return state;
	write({ ...state, solves: state.solves + 1 });
	return state;
}

/** Solves arrived from an account or an import: not a newcomer after all. */
export function checkFirstRunHistory() {
	if (state?.newcomer && localSolveCount() > state.solves + 1) {
		write({ ...state, newcomer: false });
	}
}

export function noteEdgeLabelShown(side: EdgeSide) {
	if (state && !state.labels.includes(side)) {
		write({ ...state, labels: [...state.labels, side] });
	}
}

export function readFirstRun(): FirstRunState | null {
	return state;
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function useFirstRun(): FirstRunState | null {
	return useSyncExternalStore(subscribe, readFirstRun, () => null);
}

export function isDrawerUsed(side: EdgeSide): boolean {
	try {
		return !!localStorage.getItem(DRAWER_USED_KEYS[side]);
	} catch {
		return false;
	}
}

export function usedDrawers(): EdgeSide[] {
	return (['right', 'left'] as EdgeSide[]).filter(isDrawerUsed);
}

// Drawers open right now, so a label never comes up behind an open menu.
const openDrawers = new Set<EdgeSide>();

export function noteDrawerOpen(side: EdgeSide, open: boolean) {
	if (open) openDrawers.add(side);
	else openDrawers.delete(side);
}

export function anyDrawerOpen(): boolean {
	return openDrawers.size > 0;
}

export const EDGE_LABEL_EVENT = 'edgeDrawerLabel';

export interface EdgeLabelDetail {
	side: EdgeSide;
	/** What the label must not cover. */
	digits: Band | null;
}

export function showEdgeLabel(side: EdgeSide, digits: Band | null) {
	noteEdgeLabelShown(side);
	window.dispatchEvent(new CustomEvent<EdgeLabelDetail>(EDGE_LABEL_EVENT, { detail: { side, digits } }));
}
