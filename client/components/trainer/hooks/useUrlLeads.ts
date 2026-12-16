/**
 * Tie break for the trainer's URL hooks. Each has two effects: the address moves the view, and
 * the view writes the address. When both changed in one commit (back pressed twice, or back right
 * after a click) each effect carried out its own side: the view took the address while the address
 * took the view, they swapped on every render, and React stopped the page with "Maximum update
 * depth exceeded" (#185, crash report of 2026-12-16).
 *
 * The address wins. Its effect sets the flag when it moves the view; the writing effect sees the
 * flag and leaves the address alone. The flag covers one commit: this hook's own effect clears it,
 * so call it before the two.
 */
import {MutableRefObject, useEffect, useRef} from 'react';

export function useUrlLeads(): MutableRefObject<boolean> {
	const urlLeads = useRef(false);
	useEffect(() => {
		urlLeads.current = false;
	});
	return urlLeads;
}
