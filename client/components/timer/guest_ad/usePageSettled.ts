import {useEffect, useState} from 'react';

/** True once the page has loaded and has nothing left to do, so an ad cannot slow its opening down. */
export function usePageSettled(): boolean {
	const [settled, setSettled] = useState(false);

	useEffect(() => {
		let current = true;
		const settle = () => {
			if (current) setSettled(true);
		};
		// Safari has no requestIdleCallback.
		const waitForIdle = () =>
			window.requestIdleCallback ? window.requestIdleCallback(settle, {timeout: 5000}) : setTimeout(settle, 1000);

		if (document.readyState === 'complete') waitForIdle();
		else window.addEventListener('load', waitForIdle, {once: true});
		return () => {
			current = false;
			window.removeEventListener('load', waitForIdle);
		};
	}, []);

	return settled;
}
