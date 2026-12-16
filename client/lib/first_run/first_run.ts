// The first minutes on a phone: one hint at a time (owner-approved 2026-12-17). A line under
// the digits teaches the touch start on the first solve, then the two edge menus are named
// once each, after the 2nd and the 3rd solve, or the right one to a visitor who only looks.
// Pure, so the rules are tested in node; store.ts holds the state.

import { WELCOME_CARDS } from '../welcome_cards/welcome_cards';

export type EdgeSide = 'left' | 'right';

export interface FirstRunState {
	/** False on a device that already had solves when this shipped or at sign-in. */
	newcomer: boolean;
	/** Solves saved since the first visit. */
	solves: number;
	/** Edge labels already shown, never shown twice. */
	labels: EdgeSide[];
}

const MENU_LABEL_AT = 2;
const TYPES_LABEL_AT = 3;

/** The edge label due after a solve, or null. `used` = drawers the user has already opened. */
export function labelAfterSolve(state: FirstRunState, used: EdgeSide[]): EdgeSide | null {
	if (!state.newcomer) return null;
	// A welcome card comes up after this solve: one thing on the screen at a time.
	if (WELCOME_CARDS.some((card) => !card.returning && card.atSolves === state.solves)) return null;
	const open = (side: EdgeSide) => !state.labels.includes(side) && !used.includes(side);
	if (state.solves >= MENU_LABEL_AT && open('right')) return 'right';
	if (state.solves >= TYPES_LABEL_AT && open('left')) return 'left';
	return null;
}

/** Whether a visitor who has not touched the screen for a while gets the menu's label. */
export function labelWhenIdle(state: FirstRunState, used: EdgeSide[]): boolean {
	return state.newcomer && state.solves === 0 && !state.labels.includes('right') && !used.includes('right');
}

/** A stretch of the screen's height in px, the timer digits here. */
export interface Band {
	top: number;
	bottom: number;
}

export const LABEL_HEIGHT_PX = 34;
const LABEL_GAP_PX = 6;

/**
 * How far from the notch's middle a label's middle sits: level with it, or just above or below
 * the digits, whichever is nearer. Where the digits are depends on the phone's height and on
 * the strip above them, so a fixed offset covers them on one phone or another.
 */
export function labelOffset(notchCentre: number, digits: Band | null): number {
	if (!digits) return 0;
	const above = digits.top - LABEL_GAP_PX - LABEL_HEIGHT_PX / 2;
	const below = digits.bottom + LABEL_GAP_PX + LABEL_HEIGHT_PX / 2;
	if (notchCentre <= above || notchCentre >= below) return 0;
	return (notchCentre - above <= below - notchCentre ? above : below) - notchCentre;
}

/** Null for nothing stored or anything unreadable: the device is then judged again. */
export function parseFirstRun(raw: string | null | undefined): FirstRunState | null {
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw);
		if (typeof parsed?.newcomer !== 'boolean' || typeof parsed.solves !== 'number') return null;
		const labels = Array.isArray(parsed.labels) ? parsed.labels : [];
		return {
			newcomer: parsed.newcomer,
			solves: parsed.solves,
			labels: labels.filter((side: unknown) => side === 'left' || side === 'right'),
		};
	} catch {
		return null;
	}
}
