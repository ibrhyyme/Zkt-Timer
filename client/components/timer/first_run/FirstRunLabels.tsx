import { useEffect, useRef } from 'react';
import { useGeneral } from '../../../util/hooks/useGeneral';
import { useEventListener } from '../../../util/event_handler';
import { getTimerStore } from '../../../util/store/getTimer';
import { Band, labelAfterSolve, labelWhenIdle } from '../../../lib/first_run/first_run';
import {
	anyDrawerOpen,
	checkFirstRunHistory,
	initFirstRun,
	noteFirstRunSolve,
	readFirstRun,
	showEdgeLabel,
	usedDrawers,
} from '../../../lib/first_run/store';
import {
	announcementShownThisLoad,
	featureTipShownThisLoad,
	languageSwitchCardShownThisLoad,
} from '../../../lib/feature_tips/store';

// The finished time is read first; the label comes a moment later (like a welcome card).
const AFTER_SOLVE_MS = 1000;
const IDLE_MS = 10000;

/** Where the digits are drawn: their line box leaves a sixth empty above them, a tenth below. */
function digitsBand(): Band | null {
	const rect = document.querySelector('h1.zt-time-display')?.getBoundingClientRect();
	if (!rect) return null;
	return { top: rect.top + rect.height / 6, bottom: rect.bottom - rect.height / 10 };
}

interface Props {
	/** A solve or inspection is running, or the screen is not the plain timer. */
	blocked: boolean;
}

/**
 * Decides when the edge drawers name themselves to a newcomer (lib/first_run); the drawers
 * draw the label. Draws nothing. Mounted on the phone layout only.
 */
export default function FirstRunLabels({ blocked }: Props) {
	const modals = useGeneral('modals');
	const busyRef = useRef(false);
	busyRef.current = blocked || (Array.isArray(modals) && modals.length > 0);
	const solveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		initFirstRun();

		let idleTimer: ReturnType<typeof setTimeout> | null = null;
		const stop = () => {
			if (idleTimer) clearTimeout(idleTimer);
			document.removeEventListener('pointerdown', arm, true);
		};
		const due = () => {
			const state = readFirstRun();
			return !!state && labelWhenIdle(state, usedDrawers());
		};
		// Every touch starts the wait over; once the label can no longer come, nothing listens.
		function arm() {
			if (idleTimer) clearTimeout(idleTimer);
			if (!due()) {
				stop();
				return;
			}
			idleTimer = setTimeout(() => {
				if (busyRef.current || anyDrawerOpen() || !due()) return;
				// A card already had this app open; it may still be on the screen.
				if (featureTipShownThisLoad() || announcementShownThisLoad() || languageSwitchCardShownThisLoad()) return;
				showEdgeLabel('right', digitsBand());
				stop();
			}, IDLE_MS);
		}
		document.addEventListener('pointerdown', arm, true);
		arm();

		return () => {
			stop();
			if (solveTimerRef.current) clearTimeout(solveTimerRef.current);
		};
	}, []);

	useEventListener('solveDbUpdatedEvent', checkFirstRunHistory);

	useEventListener('solveSavedEvent', () => {
		const state = noteFirstRunSolve();
		if (!state?.newcomer) return;
		if (solveTimerRef.current) clearTimeout(solveTimerRef.current);
		solveTimerRef.current = setTimeout(() => {
			if (busyRef.current || anyDrawerOpen()) return;
			// A record has the moment (its badge sits where the label would); the next solve gets it.
			if (getTimerStore('notification')) return;
			const side = labelAfterSolve(readFirstRun(), usedDrawers());
			if (side) showEdgeLabel(side, digitsBand());
		}, AFTER_SOLVE_MS);
	});

	return null;
}
