import {useState} from 'react';
import {useEventListener} from '../../../util/event_handler';

// Until the page is reloaded: leaving the timer and coming back is the same visit.
let solved = false;

/** The phone's first screen stays as it is: its ad comes after a visitor's first solve. */
export function useSolvedThisVisit(): boolean {
	const [value, setValue] = useState(solved);
	useEventListener('solveSavedEvent', () => {
		solved = true;
		setValue(true);
	});
	return value;
}
